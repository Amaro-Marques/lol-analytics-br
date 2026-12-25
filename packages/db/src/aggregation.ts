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

/** Impressão digital de um patch: quantas partidas há e quando a última entrou. */
export interface PatchFingerprint {
  readonly patch: string;
  readonly matchCount: number;
  /** `max(ingested_at)::text`, no formato que o Postgres devolve. */
  readonly maxIngestedAt: string;
}

/**
 * Patches com partidas gravadas na região, com a contagem e o instante da última ingestão.
 * Substitui a lista só de nomes: a agregação compara essa impressão digital com o marco gravado.
 * Sem ordem garantida: ordenar o texto erra entre "16.9" e "16.10", e a agregação não depende
 * da ordem.
 */
export async function listPatchFingerprints(
  db: Database,
  region: string,
): Promise<PatchFingerprint[]> {
  const rows = await db
    .select({
      patch: matches.patch,
      matchCount: sql<number>`count(*)::int`,
      maxIngestedAt: sql<string>`max(${matches.ingestedAt})::text`,
    })
    .from(matches)
    .where(eq(matches.region, region))
    .groupBy(matches.patch);
  return rows.map((row) => ({
    patch: row.patch,
    matchCount: row.matchCount,
    maxIngestedAt: row.maxIngestedAt,
  }));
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

/** Tipos de opção que vêm da ordem de habilidades, por campeão e posição (sem build). */
export type SkillOptionKind = Extract<BuildOptionKind, "skill_order" | "skill_max">;

/**
 * Quantas opções ficam, das mais jogadas para as menos: `build` conta por campeão e posição; os
 * outros tipos, dentro de cada build.
 */
export const BUILD_OPTION_LIMITS: Readonly<
  Record<Exclude<BuildOptionKind, SkillOptionKind>, number>
> = {
  build: 8,
  rune_page: 3,
  spells: 2,
  boots: 2,
  item: 6,
};

/**
 * Quantas opções de habilidade ficam por campeão e posição, das mais jogadas para as menos. Q, W e
 * E só têm seis ordens de máximo: guardando todas, a soma delas é a amostra, o denominador da
 * escolha de cada ordem e de cada caminho.
 */
export const SKILL_OPTION_LIMITS: Readonly<Record<SkillOptionKind, number>> = {
  skill_order: 3,
  skill_max: 6,
};

/**
 * Pontos de habilidade comparados na ordem (`skill_order`). Só entra quem chegou a esse nível, para
 * que partidas curtas não virem caminhos à parte; o mesmo corte vale para `skill_max`. No nível 13
 * a primeira habilidade já está no máximo e a segunda está perto: ele mantém 48% dos suportes
 * na amostra, contra 17% no nível 15 (patch 16.23 da br1).
 */
export const SKILL_ORDER_POINTS = 13;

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

/**
 * Conta a ordem de habilidades por (posição, campeão) num (região, patch), numa única consulta:
 * - `skill_order`: os primeiros SKILL_ORDER_POINTS pontos, como slots (1 Q, 2 W, 3 E, 4 R);
 * - `skill_max`: Q, W e E pela ordem em que receberam o quinto ponto. A que não chegou ao máximo
 *   fica depois, pela quantidade de pontos; empate segue a ordem Q, W, E.
 *
 * Só entram participantes com a timeline lida e pelo menos SKILL_ORDER_POINTS pontos. As opções
 * não pertencem a uma build: `build` vem vazio.
 */
export async function countSkillOptions(
  db: Database,
  region: string,
  patch: string,
): Promise<BuildOptionCount[]> {
  const limits = sql.join(
    Object.entries(SKILL_OPTION_LIMITS).map(([kind, limit]) => sql`(${kind}::text, ${limit}::int)`),
    sql`, `,
  );

  const query = sql`
    with skills as (
      select role, champion_id, win, string_to_array(skill_order, null) as points
      from ${matchParticipants}
      where region = ${region} and patch = ${patch} and role is not null
        and char_length(skill_order) >= ${SKILL_ORDER_POINTS}::int
    ),
    options as (
      select role, champion_id, 'skill_order' as kind,
        array(
          select position(point in 'QWER')
          from unnest(points[1:${SKILL_ORDER_POINTS}::int]) with ordinality as step(point, n)
          order by n
        ) as ids,
        win
      from skills
      union all
      select role, champion_id, 'skill_max',
        array(
          select slot
          from unnest(array['Q', 'W', 'E']) with ordinality as skill(letter, slot)
          order by
            coalesce(
              (array_positions(points, letter))[5],
              100 - cardinality(array_positions(points, letter))
            ),
            slot
        ),
        win
      from skills
    ),
    counted as (
      select role, champion_id, kind, ids,
        count(*)::int as games,
        sum(case when win then 1 else 0 end)::int as wins
      from options
      where 0 <> all(ids)
      group by role, champion_id, kind, ids
    ),
    ranked as (
      select counted.*, row_number() over (
        partition by role, champion_id, kind order by games desc, wins desc, ids
      ) as position
      from counted
    )
    select ranked.role, ranked.champion_id as "championId", '{}'::int[] as build, ranked.kind,
      ranked.ids, ranked.games, ranked.wins
    from ranked
    join (values ${limits}) as limits(kind, max_options) on limits.kind = ranked.kind
    where ranked.position <= limits.max_options
    order by ranked.role, ranked.champion_id, ranked.kind, ranked.position`;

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

export interface PatchSample {
  readonly patch: string;
  readonly role: string;
  /** Linhas com `wilson_lower`, ou seja, campeões com amostra suficiente na posição. */
  readonly ranked: number;
  /** Soma de `games` da posição. */
  readonly games: number;
}

/** Amostra de cada (patch, posição) da região, para o site escolher o patch em uso. */
export async function listPatchSamples(db: Database, region: string): Promise<PatchSample[]> {
  return db
    .select({
      patch: championRoleStats.patch,
      role: championRoleStats.role,
      ranked: sql<number>`count(${championRoleStats.wilsonLower})::int`,
      games: sql<number>`sum(${championRoleStats.games})::int`,
    })
    .from(championRoleStats)
    .where(eq(championRoleStats.region, region))
    .groupBy(championRoleStats.patch, championRoleStats.role);
}
