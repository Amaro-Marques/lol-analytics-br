/**
 * Limpeza das partidas brutas: por região, ficam só os 2 patches mais novos.
 * Sem `--apply`, só simula. A limpeza no banco real não entra nesta onda.
 */
import { listPatchFingerprints } from "@lol/db/aggregation";
import { createDb } from "@lol/db/client";
import {
  AGGREGATE_KIND,
  deleteMatchesByIds,
  getIngestionCursor,
  listMatchIdsForPatch,
  listPatchMatchSummaries,
  lockAggregateCursor,
  PURGED_AGGREGATE_CURSOR,
  setIngestionCursor,
  withReadOnly,
  type Database,
} from "@lol/db/ingestion";
import { comparePatches } from "@lol/shared/patch";
import { parseServerEnv } from "@lol/shared/env";
import { AGGREGATION_VERSION, aggregationMark } from "./aggregation/aggregate";
import { DEFAULT_INGEST_CONFIG } from "./config";
import { createWorkerLogger } from "./log";

const logger = createWorkerLogger("purge-matches");

/** Quantos patches mais novos ficam com partidas brutas, por região. */
export const RETAINED_PATCHES = 2;
/** Partidas apagadas por transação. */
export const PURGE_BATCH_SIZE = 500;

export interface PatchPurgePlan {
  readonly region: string;
  readonly patch: string;
  readonly keep: boolean;
  readonly matches: number;
  readonly participants: number;
  readonly firstStartedAt: Date | null;
  readonly lastStartedAt: Date | null;
  readonly markCurrent: boolean;
  readonly purged: boolean;
  readonly reason: string | null;
}

export interface PurgePlan {
  readonly patches: readonly PatchPurgePlan[];
  /** Partidas que a limpeza apagaria agora. */
  readonly deleteMatches: number;
}

export interface PurgeSkip {
  readonly region: string;
  readonly patch: string;
  readonly reason: string;
}

export interface PurgeNotCleaned {
  readonly region: string;
  readonly patch: string;
  readonly matches: number;
  readonly reason: string;
}

export interface PurgeApplyResult {
  readonly plan: PurgePlan;
  /** Partidas de fato apagadas nesta rodada. */
  readonly deletedMatches: number;
  /** Patches que o plano ia limpar e que ficaram, com o motivo. */
  readonly skipped: readonly PurgeSkip[];
  /** Patches que o plano já deixou de fora ("não limpa"), com o motivo. */
  readonly notCleaned: readonly PurgeNotCleaned[];
}

export interface PurgeHooks {
  /** Roda depois de cada lote apagado. Só para testes de interrupção. */
  readonly afterBatch?: (region: string, patch: string, deleted: number) => Promise<void>;
}

export function databaseHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "(host inválido)";
  }
}

export function formatPurgeDate(value: Date | null): string {
  return value === null ? "-" : value.toISOString();
}

/** Campos do relatório de um patch, já com as datas em texto. */
export function purgePatchReport(item: PatchPurgePlan): {
  readonly region: string;
  readonly patch: string;
  readonly action: string;
  readonly matches: number;
  readonly participants: number;
  readonly firstStartedAt: string;
  readonly lastStartedAt: string;
  readonly markCurrent: boolean;
  readonly reason: string | null;
} {
  return {
    region: item.region,
    patch: item.patch,
    action: item.keep ? "fica" : item.markCurrent ? "sai" : "não limpa",
    matches: item.matches,
    participants: item.participants,
    firstStartedAt: formatPurgeDate(item.firstStartedAt),
    lastStartedAt: formatPurgeDate(item.lastStartedAt),
    markCurrent: item.markCurrent,
    reason: item.reason,
  };
}

export async function planPurge(
  db: Database,
  regions: readonly string[],
  minSampleGames: number,
): Promise<PurgePlan> {
  const patches: PatchPurgePlan[] = [];
  let deleteMatches = 0;

  for (const region of regions) {
    const summaries = await listPatchMatchSummaries(db, region);
    const fingerprints = await listPatchFingerprints(db, region);
    const fingerprintByPatch = new Map(fingerprints.map((item) => [item.patch, item]));
    const newest = [...summaries]
      .map((item) => item.patch)
      .toSorted((a, b) => comparePatches(b, a))
      .slice(0, RETAINED_PATCHES);
    const keep = new Set(newest);

    for (const summary of summaries.toSorted((a, b) => comparePatches(b.patch, a.patch))) {
      const stored = await getIngestionCursor(db, region, AGGREGATE_KIND, summary.patch);
      const fingerprint = fingerprintByPatch.get(summary.patch);
      const expected =
        fingerprint === undefined
          ? null
          : aggregationMark(minSampleGames, fingerprint, AGGREGATION_VERSION);
      const purged = stored === PURGED_AGGREGATE_CURSOR;
      const markCurrent = purged || (expected !== null && stored === expected);
      const retain = keep.has(summary.patch);
      let reason: string | null = null;
      if (!retain && !markCurrent) {
        reason = "marco de agregação vencido ou ausente";
      }
      if (!retain && markCurrent) deleteMatches += summary.matches;
      patches.push({
        region,
        patch: summary.patch,
        keep: retain,
        matches: summary.matches,
        participants: summary.participants,
        firstStartedAt: summary.firstStartedAt,
        lastStartedAt: summary.lastStartedAt,
        markCurrent,
        purged,
        reason,
      });
    }
  }

  return { patches, deleteMatches };
}

export async function simulatePurge(
  db: Database,
  regions: readonly string[],
  minSampleGames: number,
): Promise<PurgePlan> {
  return withReadOnly(db, (tx) => planPurge(tx, regions, minSampleGames));
}

/**
 * Confere o marco de novo, com a linha travada, e só então grava `purged`.
 * Se a impressão digital mudou, este patch não é limpo.
 */
async function claimPatchForPurge(
  db: Database,
  region: string,
  patch: string,
  minSampleGames: number,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }> {
  return db.transaction(async (tx) => {
    const stored = await lockAggregateCursor(tx, region, patch);
    if (stored === PURGED_AGGREGATE_CURSOR) return { ok: true };

    const fingerprints = await listPatchFingerprints(tx, region);
    const fingerprint = fingerprints.find((item) => item.patch === patch);
    const expected =
      fingerprint === undefined
        ? null
        : aggregationMark(minSampleGames, fingerprint, AGGREGATION_VERSION);
    if (stored === null || expected === null || stored !== expected) {
      return { ok: false, reason: "marco de agregação vencido ou ausente" };
    }

    await setIngestionCursor(tx, region, AGGREGATE_KIND, patch, PURGED_AGGREGATE_CURSOR);
    return { ok: true };
  });
}

export async function applyPurge(
  db: Database,
  regions: readonly string[],
  minSampleGames: number,
  expectMatches: number,
  hooks: PurgeHooks = {},
  batchSize: number = PURGE_BATCH_SIZE,
): Promise<PurgeApplyResult> {
  const plan = await planPurge(db, regions, minSampleGames);
  if (plan.deleteMatches !== expectMatches) {
    throw new Error(
      `Total de partidas diferente da simulação: esperado ${expectMatches}, agora ${plan.deleteMatches}. Nada foi apagado.`,
    );
  }

  let deletedMatches = 0;
  const skipped: PurgeSkip[] = [];
  const notCleaned: PurgeNotCleaned[] = [];

  for (const item of plan.patches) {
    if (item.keep) continue;
    if (!item.markCurrent) {
      notCleaned.push({
        region: item.region,
        patch: item.patch,
        matches: item.matches,
        reason: item.reason ?? "marco de agregação vencido ou ausente",
      });
      continue;
    }
    const claimed = await claimPatchForPurge(db, item.region, item.patch, minSampleGames);
    if (!claimed.ok) {
      skipped.push({ region: item.region, patch: item.patch, reason: claimed.reason });
      continue;
    }
    for (;;) {
      const ids = await listMatchIdsForPatch(db, item.region, item.patch, batchSize);
      if (ids.length === 0) break;
      const deleted = await db.transaction(async (tx) => deleteMatchesByIds(tx, ids));
      deletedMatches += deleted;
      if (hooks.afterBatch !== undefined) await hooks.afterBatch(item.region, item.patch, deleted);
    }
  }

  return { plan, deletedMatches, skipped, notCleaned };
}

/** Só dígitos. Vazio, espaço ou texto não viram total. */
export function parseExpectMatches(raw: string): number | undefined {
  if (!/^\d+$/.test(raw)) return undefined;
  return Number(raw);
}

export function parsePurgeArgs(argv: readonly string[]): {
  apply: boolean;
  expectMatches: number | undefined;
} {
  const apply = argv.includes("--apply");
  const expectArg = argv.find((arg) => arg.startsWith("--expect-matches="));
  const expectMatches =
    expectArg === undefined
      ? undefined
      : parseExpectMatches(expectArg.slice("--expect-matches=".length));
  return { apply, expectMatches };
}

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const { apply, expectMatches } = parsePurgeArgs(process.argv.slice(2));
  const { db, close } = createDb(env.DATABASE_URL);
  logger.info({ host: databaseHost(env.DATABASE_URL) }, "Banco da limpeza");

  try {
    if (!apply) {
      const plan = await simulatePurge(
        db,
        env.INGEST_REGIONS,
        DEFAULT_INGEST_CONFIG.minSampleGames,
      );
      for (const item of plan.patches) {
        logger.info(purgePatchReport(item), "Patch");
      }
      logger.info({ deleteMatches: plan.deleteMatches }, "Simulação concluída");
      return;
    }

    if (expectMatches === undefined || !Number.isInteger(expectMatches) || expectMatches < 0) {
      throw new Error("Apagar exige --apply --expect-matches=<total da simulação>.");
    }

    const result = await applyPurge(
      db,
      env.INGEST_REGIONS,
      DEFAULT_INGEST_CONFIG.minSampleGames,
      expectMatches,
    );
    for (const item of result.notCleaned) {
      logger.info(item, "Patch não limpo");
    }
    for (const item of result.skipped) {
      logger.info(item, "Patch pulado");
    }
    logger.info(
      {
        deletedMatches: result.deletedMatches,
        skipped: result.skipped,
        notCleaned: result.notCleaned,
      },
      "Limpeza concluída",
    );
    if (result.skipped.length > 0) process.exitCode = 1;
  } finally {
    await close();
  }
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("purge-matches.ts") || entry.endsWith("purge-matches.js")) {
  main().catch((error: unknown) => {
    logger.fatal({ err: error }, "Falha na limpeza");
    process.exitCode = 1;
  });
}
