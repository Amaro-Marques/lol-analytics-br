import { and, desc, eq, sql } from "drizzle-orm";
import { championRoleStats } from "@lol/db/schema";
import { getDb } from "./db";
import type { StatRow } from "./meta-view";

/** Região exibida no site: a mesma configurada em INGEST_REGIONS (br1 no recorte inicial). */
export const DEFAULT_REGION = "br1";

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
export async function latestPatch(region = DEFAULT_REGION): Promise<string | null> {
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
export async function statsForPatch(patch: string, region = DEFAULT_REGION): Promise<StatRow[]> {
  const records = await getDb()
    .select()
    .from(championRoleStats)
    .where(and(eq(championRoleStats.region, region), eq(championRoleStats.patch, patch)))
    .orderBy(championRoleStats.role, desc(championRoleStats.games));
  return records.map(toStatRow);
}

/** Linhas de um campeão, uma por posição, no patch e na região. */
export async function statsForChampion(
  championId: number,
  patch: string,
  region = DEFAULT_REGION,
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
