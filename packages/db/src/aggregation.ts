/**
 * Consultas da agregação por patch. A contagem roda no Postgres; as fórmulas ficam em
 * `@lol/shared/stats`. Reexecutar a agregação de um (região, patch) substitui as linhas dele.
 */
import { and, eq, isNotNull, sql } from "drizzle-orm";
import type { Database } from "./ingestion";
import {
  type BuildOptionKind,
  championBuildOptions,
  championRoleStats,
  matchParticipants,
  matches,
} from "./schema";

export type ChampionRoleStatInsert = typeof championRoleStats.$inferInsert;
export type ChampionBuildOptionInsert = typeof championBuildOptions.$inferInsert;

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

/** Jogos e vitórias de uma opção de build de um campeão numa posição. */
export interface BuildOptionCount {
  readonly role: string;
  readonly championId: number;
  /** Runa principal e os dois itens da build a que a opção pertence. */
  readonly build: number[];
  readonly kind: BuildOptionKind;
  readonly ids: number[];
  readonly games: number;
  readonly wins: number;
}

/** Itens do patch que a contagem separa: completos (para as builds e itens) e botas. */
export interface ItemGroups {
  readonly completed: readonly number[];
  readonly boots: readonly number[];
}

/**
 * Quantas opções ficam, das mais jogadas para as menos: `build` conta por campeão e posição; os
 * outros tipos, dentro de cada build.
 */
export const BUILD_OPTION_LIMITS: Readonly<Record<BuildOptionKind, number>> = {
  build: 8,
  rune_page: 3,
  spells: 2,
  boots: 2,
  item: 6,
};

/**
 * Linhas por insert. O Postgres aceita até 65.535 parâmetros por consulta; com 8 a 10 colunas por
 * linha, mil linhas ficam bem abaixo disso.
 */
export const INSERT_CHUNK_ROWS = 1000;

function chunks<T>(rows: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let start = 0; start < rows.length; start += INSERT_CHUNK_ROWS) {
    result.push(rows.slice(start, start + INSERT_CHUNK_ROWS));
  }
  return result;
}

/** Lista de inteiros no formato de array do Postgres, para ir num único parâmetro. */
function intArrayLiteral(values: readonly number[]): string {
  return `{${values.map((value) => Math.trunc(value)).join(",")}}`;
}

/**
 * Conta as builds por (posição, campeão) num (região, patch), numa única consulta. Uma build é a
 * runa principal com um par de itens completos que terminaram a partida juntos; uma partida com
 * três itens completos entra em três builds. Ficam as mais jogadas (BUILD_OPTION_LIMITS.build) e,
 * dentro de cada uma, as páginas de runas, feitiços, botas e os outros itens completos mais usados.
 * Runas fora do formato esperado deixam a partida fora das builds, sem erro.
 *
 * Os itens são os seis espaços finais, sem o amuleto (`items[7]`). Sem a timeline, o par não diz
 * a ordem de compra.
 */
export async function countBuildOptions(
  db: Database,
  region: string,
  patch: string,
  items: ItemGroups,
): Promise<BuildOptionCount[]> {
  const runeId = (path: string) => sql.raw(`(runes #>> '{${path}}')::int`);
  const limits = sql.join(
    Object.entries(BUILD_OPTION_LIMITS).map(([kind, limit]) => sql`(${kind}::text, ${limit}::int)`),
    sql`, `,
  );

  const query = sql`
    with base as (
      select role, champion_id, win, spells, runes,
        ${runeId("styles,0,selections,0,perk")} as keystone,
        array(
          select distinct item from unnest(items[1:6]) as item
          where item = any(${intArrayLiteral(items.completed)}::int[]) order by item
        ) as completed,
        array(
          select distinct item from unnest(items[1:6]) as item
          where item = any(${intArrayLiteral(items.boots)}::int[])
        ) as boots
      from ${matchParticipants}
      where region = ${region} and patch = ${patch} and role is not null
    ),
    pairs as (
      select base.*, array[base.keystone, a.item, b.item] as build
      from base,
        unnest(base.completed) with ordinality as a(item, n),
        unnest(base.completed) with ordinality as b(item, n)
      where a.n < b.n and base.keystone is not null
    ),
    top_builds as (
      select role, champion_id, build
      from (
        select role, champion_id, build, row_number() over (
          partition by role, champion_id
          order by count(*) desc, sum(case when win then 1 else 0 end) desc, build
        ) as position
        from pairs
        group by role, champion_id, build
      ) as ranked_builds
      where position <= ${BUILD_OPTION_LIMITS.build}::int
    ),
    members as (
      select pairs.* from pairs join top_builds using (role, champion_id, build)
    ),
    options as (
      select role, champion_id, build, 'build' as kind, build as ids, win
      from members
      union all
      select role, champion_id, build, 'spells',
        array[least(spells[1], spells[2]), greatest(spells[1], spells[2])], win
      from members where cardinality(spells) = 2
      union all
      select role, champion_id, build, 'rune_page', array[
        ${runeId("styles,0,style")},
        ${runeId("styles,0,selections,0,perk")},
        ${runeId("styles,0,selections,1,perk")},
        ${runeId("styles,0,selections,2,perk")},
        ${runeId("styles,0,selections,3,perk")},
        ${runeId("styles,1,style")},
        ${runeId("styles,1,selections,0,perk")},
        ${runeId("styles,1,selections,1,perk")},
        ${runeId("statPerks,offense")},
        ${runeId("statPerks,flex")},
        ${runeId("statPerks,defense")}
      ], win
      from members
      union all
      select role, champion_id, build, 'boots', array[boot], win
      from members, unnest(members.boots) as boot
      union all
      select role, champion_id, build, 'item', array[item], win
      from members, unnest(members.completed) as item
      where item <> all(members.build[2:3])
    ),
    counted as (
      select role, champion_id, build, kind, ids,
        count(*)::int as games,
        sum(case when win then 1 else 0 end)::int as wins
      from options
      where array_position(ids, null) is null
      group by role, champion_id, build, kind, ids
    ),
    ranked as (
      select counted.*, row_number() over (
        partition by role, champion_id, build, kind order by games desc, wins desc, ids
      ) as position
      from counted
    )
    select ranked.role, ranked.champion_id as "championId", ranked.build, ranked.kind, ranked.ids,
      ranked.games, ranked.wins
    from ranked
    join (values ${limits}) as limits(kind, max_options) on limits.kind = ranked.kind
    where ranked.position <= limits.max_options
    order by ranked.role, ranked.champion_id, ranked.build, ranked.kind, ranked.position`;

  const result = await db.execute(query);
  return rowsOf<BuildOptionCount>(result);
}

/** O postgres-js devolve as linhas como array; o PGlite (testes), dentro de `rows`. */
function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return (result as { rows: T[] }).rows;
}

/**
 * Substitui as opções de build de um (região, patch) pelas recalculadas, numa transação, como
 * `replaceChampionRoleStats`.
 */
export async function replaceChampionBuildOptions(
  db: Database,
  region: string,
  patch: string,
  rows: readonly ChampionBuildOptionInsert[],
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .delete(championBuildOptions)
      .where(and(eq(championBuildOptions.region, region), eq(championBuildOptions.patch, patch)));
    // Um patch tem milhares de opções: em partes, dentro da mesma transação.
    for (const part of chunks(rows)) {
      await tx.insert(championBuildOptions).values(part);
    }
  });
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
    for (const part of chunks(rows)) {
      await tx.insert(championRoleStats).values(part);
    }
  });
}
