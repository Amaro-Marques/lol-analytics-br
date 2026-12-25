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
  PURGED_AGGREGATE_CURSOR,
  setIngestionCursor,
  withReadOnly,
  type Database,
} from "@lol/db/ingestion";
import { comparePatches } from "@lol/shared/patch";
import { parseServerEnv } from "@lol/shared/env";
import pino from "pino";

import { AGGREGATION_VERSION, aggregationMark } from "./aggregation/aggregate";
import { DEFAULT_INGEST_CONFIG } from "./config";

const logger = pino({ name: "purge-matches", level: "info" });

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

export async function applyPurge(
  db: Database,
  regions: readonly string[],
  minSampleGames: number,
  expectMatches: number,
  hooks: PurgeHooks = {},
  batchSize: number = PURGE_BATCH_SIZE,
): Promise<PurgePlan> {
  const plan = await planPurge(db, regions, minSampleGames);
  if (plan.deleteMatches !== expectMatches) {
    throw new Error(
      `Total de partidas diferente da simulação: esperado ${expectMatches}, agora ${plan.deleteMatches}. Nada foi apagado.`,
    );
  }

  for (const item of plan.patches) {
    if (item.keep || !item.markCurrent) continue;
    await setIngestionCursor(db, item.region, AGGREGATE_KIND, item.patch, PURGED_AGGREGATE_CURSOR);
    for (;;) {
      const ids = await listMatchIdsForPatch(db, item.region, item.patch, batchSize);
      if (ids.length === 0) break;
      const deleted = await db.transaction(async (tx) => deleteMatchesByIds(tx, ids));
      if (hooks.afterBatch !== undefined) await hooks.afterBatch(item.region, item.patch, deleted);
    }
  }

  return plan;
}

function parseArgs(argv: readonly string[]): { apply: boolean; expectMatches: number | undefined } {
  const apply = argv.includes("--apply");
  const expectArg = argv.find((arg) => arg.startsWith("--expect-matches="));
  const expectMatches =
    expectArg === undefined ? undefined : Number(expectArg.slice("--expect-matches=".length));
  return { apply, expectMatches };
}

function formatDate(value: Date | null): string {
  return value === null ? "-" : value.toISOString();
}

async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const { apply, expectMatches } = parseArgs(process.argv.slice(2));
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
        logger.info(
          {
            region: item.region,
            patch: item.patch,
            action: item.keep ? "fica" : item.markCurrent ? "sai" : "não limpa",
            matches: item.matches,
            participants: item.participants,
            firstStartedAt: formatDate(item.firstStartedAt),
            lastStartedAt: formatDate(item.lastStartedAt),
            markCurrent: item.markCurrent,
            reason: item.reason,
          },
          "Patch",
        );
      }
      logger.info({ deleteMatches: plan.deleteMatches }, "Simulação concluída");
      return;
    }

    if (expectMatches === undefined || !Number.isInteger(expectMatches) || expectMatches < 0) {
      throw new Error("Apagar exige --apply --expect-matches=<total da simulação>.");
    }

    const plan = await applyPurge(
      db,
      env.INGEST_REGIONS,
      DEFAULT_INGEST_CONFIG.minSampleGames,
      expectMatches,
    );
    logger.info({ deleteMatches: plan.deleteMatches }, "Limpeza concluída");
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
