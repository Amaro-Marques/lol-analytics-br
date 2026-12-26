import { unstable_cache } from "next/cache";
import { and, desc, eq } from "drizzle-orm";
import { listPatchSamples, type PatchSample } from "@lol/db/aggregation";
import { championBuildOptions, championRoleStats } from "@lol/db/schema";
import { WEB_STATEMENT_TIMEOUT_MS, withStatementTimeout } from "@lol/db/timeout";
import { comparePatches } from "@lol/shared/patch";
import { ROLES } from "@lol/shared/roles";
import { getDb } from "./db";
import type { BuildOptionRow, StatRow } from "./meta-view";
import { getDefaultRegion } from "./regions";

/**
 * As consultas ficam em cache de uma hora. As páginas são renderizadas por requisição, então o
 * build não consulta o banco (no CI não há Postgres).
 */
const CACHE_OPTIONS = { revalidate: 60 * 60 };

type StatRecord = typeof championRoleStats.$inferSelect;

function toStatRow(record: StatRecord): StatRow {
  return {
    role: record.role,
    championId: record.championId,
    games: record.games,
    wins: record.wins,
    winRate: Number(record.winRate),
    pickRate: Number(record.pickRate),
    wilsonLower: record.wilsonLower === null ? null : Number(record.wilsonLower),
  };
}

/** Campeões com amostra que cada posição precisa ter para o patch estar pronto (DECISIONS, 037). */
export const MIN_RANKED_CHAMPIONS_PER_ROLE = 10;

export interface PatchInUse {
  readonly patch: string;
  /** Patch mais novo que ainda não tem amostra. Null quando `patch` já é o mais novo. */
  readonly pending: string | null;
}

/**
 * Escolhe entre os dois patches mais novos: o mais novo que estiver pronto; se nenhum estiver, o
 * que tiver mais campeões com amostra, depois mais jogos, e por fim o mais novo. Sem linhas, null.
 */
export function choosePatch(samples: readonly PatchSample[]): PatchInUse | null {
  const candidates = [...new Set(samples.map((sample) => sample.patch))]
    .toSorted((a, b) => comparePatches(b, a))
    .slice(0, 2);
  const [newest] = candidates;
  if (newest === undefined) return null;

  const rankedIn = (patch: string, role: string) =>
    samples.find((sample) => sample.patch === patch && sample.role === role)?.ranked ?? 0;
  const isReady = (patch: string) =>
    ROLES.every((role) => rankedIn(patch, role) >= MIN_RANKED_CHAMPIONS_PER_ROLE);
  const total = (patch: string, field: "ranked" | "games") =>
    samples.reduce((sum, sample) => (sample.patch === patch ? sum + sample[field] : sum), 0);
  // Positivo quando `a` tem mais amostra que `b`.
  const compareSamples = (a: string, b: string) =>
    total(a, "ranked") - total(b, "ranked") || total(a, "games") - total(b, "games");
  // Os candidatos vão do mais novo ao mais antigo: no empate total, fica o primeiro.
  const patch =
    candidates.find(isReady) ??
    candidates.reduce((best, other) => (compareSamples(other, best) > 0 ? other : best));

  return { patch, pending: patch === newest ? null : newest };
}

async function queryPatchInUse(region: string): Promise<PatchInUse | null> {
  return choosePatch(
    await withStatementTimeout(getDb(), WEB_STATEMENT_TIMEOUT_MS, (tx) =>
      listPatchSamples(tx, region),
    ),
  );
}

/** Todas as linhas de um patch na região. */
async function queryStatsForPatch(patch: string, region: string): Promise<StatRow[]> {
  const records = await withStatementTimeout(getDb(), WEB_STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select()
      .from(championRoleStats)
      .where(and(eq(championRoleStats.region, region), eq(championRoleStats.patch, patch)))
      .orderBy(championRoleStats.role, desc(championRoleStats.games)),
  );
  return records.map(toStatRow);
}

/** Linhas de um campeão, uma por posição, no patch e na região. */
async function queryStatsForChampion(
  championId: number,
  patch: string,
  region: string,
): Promise<StatRow[]> {
  const records = await withStatementTimeout(getDb(), WEB_STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select()
      .from(championRoleStats)
      .where(
        and(
          eq(championRoleStats.region, region),
          eq(championRoleStats.patch, patch),
          eq(championRoleStats.championId, championId),
        ),
      )
      .orderBy(championRoleStats.role),
  );
  return records.map(toStatRow);
}

/** Builds de um campeão e as opções de cada uma, em todas as posições, no patch e na região. */
async function queryBuildsForChampion(
  championId: number,
  patch: string,
  region: string,
): Promise<BuildOptionRow[]> {
  const records = await withStatementTimeout(getDb(), WEB_STATEMENT_TIMEOUT_MS, (tx) =>
    tx
      .select({
        role: championBuildOptions.role,
        build: championBuildOptions.build,
        kind: championBuildOptions.kind,
        ids: championBuildOptions.ids,
        games: championBuildOptions.games,
        wins: championBuildOptions.wins,
      })
      .from(championBuildOptions)
      .where(
        and(
          eq(championBuildOptions.region, region),
          eq(championBuildOptions.patch, patch),
          eq(championBuildOptions.championId, championId),
        ),
      )
      .orderBy(
        championBuildOptions.role,
        championBuildOptions.kind,
        desc(championBuildOptions.games),
      ),
  );
  return records;
}

// O Next põe os argumentos na chave do cache, então cada patch e cada campeão tem a sua entrada.
// Chave própria: o cache da Vercel sobrevive ao deploy, e a antiga guardava só o texto do patch.
const cachedPatchInUse = unstable_cache(
  queryPatchInUse,
  ["meta", "patch-in-use", "v1"],
  CACHE_OPTIONS,
);
const cachedStatsForPatch = unstable_cache(
  queryStatsForPatch,
  ["meta", "stats-for-patch"],
  CACHE_OPTIONS,
);
const cachedStatsForChampion = unstable_cache(
  queryStatsForChampion,
  ["meta", "stats-for-champion"],
  CACHE_OPTIONS,
);

const cachedBuildsForChampion = unstable_cache(
  queryBuildsForChampion,
  ["meta", "builds-for-champion"],
  CACHE_OPTIONS,
);

export function buildsForChampion(
  championId: number,
  patch: string,
  region = getDefaultRegion(),
): Promise<BuildOptionRow[]> {
  return cachedBuildsForChampion(championId, patch, region);
}

export function patchInUse(region = getDefaultRegion()): Promise<PatchInUse | null> {
  return cachedPatchInUse(region);
}

export function statsForPatch(patch: string, region = getDefaultRegion()): Promise<StatRow[]> {
  return cachedStatsForPatch(patch, region);
}

export function statsForChampion(
  championId: number,
  patch: string,
  region = getDefaultRegion(),
): Promise<StatRow[]> {
  return cachedStatsForChampion(championId, patch, region);
}
