/**
 * Consultas da agregação por patch. A contagem roda no Postgres; as fórmulas ficam em
 * `@lol/shared/stats`. Reexecutar a agregação de um (região, patch) substitui as linhas dele.
 */
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Database } from "./ingestion";
import { championRoleStats, matchParticipants, matches } from "./schema";

export type ChampionRoleStatInsert = typeof championRoleStats.$inferInsert;

/** Jogos e vitórias de um campeão numa posição, num (região, patch). */
export interface RoleCount {
  readonly role: string;
  readonly championId: number;
  readonly games: number;
  readonly wins: number;
}

/**
 * Patches com partidas gravadas na região. Sem ordem garantida: ordenar o texto erra entre "16.9"
 * e "16.10", e a agregação não depende da ordem.
 */
export async function listPatches(db: Database, region: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ patch: matches.patch })
    .from(matches)
    .where(eq(matches.region, region));
  return rows.map((row) => row.patch);
}

/**
 * Conta jogos e vitórias por (posição, campeão). Participantes sem posição ficam de fora, porque
 * não dá para atribuí-los a uma linha da tabela.
 */
export async function countChampionRoles(
  db: Database,
  region: string,
  patch: string,
): Promise<RoleCount[]> {
  const rows = await db
    .select({
      role: matchParticipants.role,
      championId: matchParticipants.championId,
      games: sql<number>`count(*)::int`,
      wins: sql<number>`sum(case when ${matchParticipants.win} then 1 else 0 end)::int`,
    })
    .from(matchParticipants)
    .where(
      and(
        eq(matchParticipants.region, region),
        eq(matchParticipants.patch, patch),
        isNotNull(matchParticipants.role),
      ),
    )
    .groupBy(matchParticipants.role, matchParticipants.championId);

  return rows.flatMap((row) =>
    row.role === null
      ? []
      : [{ role: row.role, championId: row.championId, games: row.games, wins: row.wins }],
  );
}

/**
 * Substitui as linhas de um (região, patch) pelas recalculadas, numa transação: quem lê nunca vê
 * o patch pela metade.
 */
export async function replaceChampionRoleStats(
  db: Database,
  region: string,
  patch: string,
  rows: readonly ChampionRoleStatInsert[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(championRoleStats)
      .where(and(eq(championRoleStats.region, region), eq(championRoleStats.patch, patch)));
    if (rows.length > 0) {
      await tx.insert(championRoleStats).values([...rows]);
    }
  });
}
