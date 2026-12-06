import { unstable_cache } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { championBuildOptions, championRoleStats } from "@lol/db/schema";
import { getDb } from "./db";
import type { BuildOptionRow, StatRow } from "./meta-view";

/** Região exibida no site: a mesma configurada em INGEST_REGIONS (br1 no recorte inicial). */
export const DEFAULT_REGION = "br1";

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

/**
 * Patch mais recente com estatística na região. Compara as partes numéricas do patch, então
 * "16.9" fica antes de "16.10".
 */
async function queryLatestPatch(region: string): Promise<string | null> {
  const [row] = await getDb()
    .select({ patch: championRoleStats.patch })
    .from(championRoleStats)
    .where(eq(championRoleStats.region, region))
    .groupBy(championRoleStats.patch)
    .orderBy(desc(sql`string_to_array(${championRoleStats.patch}, '.')::int[]`))
    .limit(1);
  return row?.patch ?? null;
}

/** Todas as linhas de um patch na região. */
async function queryStatsForPatch(patch: string, region: string): Promise<StatRow[]> {
  const records = await getDb()
    .select()
    .from(championRoleStats)
    .where(and(eq(championRoleStats.region, region), eq(championRoleStats.patch, patch)))
    .orderBy(championRoleStats.role, desc(championRoleStats.games));
  return records.map(toStatRow);
}

/** Linhas de um campeão, uma por posição, no patch e na região. */
async function queryStatsForChampion(
  championId: number,
  patch: string,
  region: string,
): Promise<StatRow[]> {
  const records = await getDb()
    .select()
    .from(championRoleStats)
    .where(
      and(
        eq(championRoleStats.region, region),
        eq(championRoleStats.patch, patch),
        eq(championRoleStats.championId, championId),
      ),
    )
    .orderBy(championRoleStats.role);
  return records.map(toStatRow);
}

/** Builds de um campeão e as opções de cada uma, em todas as posições, no patch e na região. */
async function queryBuildsForChampion(
  championId: number,
  patch: string,
  region: string,
): Promise<BuildOptionRow[]> {
  const records = await getDb()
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
    );
  return records;
}

// O Next põe os argumentos na chave do cache, então cada patch e cada campeão tem a sua entrada.
const cachedLatestPatch = unstable_cache(queryLatestPatch, ["meta", "latest-patch"], CACHE_OPTIONS);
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
  region = DEFAULT_REGION,
): Promise<BuildOptionRow[]> {
  return cachedBuildsForChampion(championId, patch, region);
}

export function latestPatch(region = DEFAULT_REGION): Promise<string | null> {
  return cachedLatestPatch(region);
}

export function statsForPatch(patch: string, region = DEFAULT_REGION): Promise<StatRow[]> {
  return cachedStatsForPatch(patch, region);
}

export function statsForChampion(
  championId: number,
  patch: string,
  region = DEFAULT_REGION,
): Promise<StatRow[]> {
  return cachedStatsForChampion(championId, patch, region);
}
