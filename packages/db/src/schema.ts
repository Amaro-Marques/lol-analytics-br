/**
 * Schema do Postgres (Drizzle). Convenções:
 * - chave gerada pelo banco (`bigint` identity) quando a chave é nossa;
 * - `text` quando a chave é o id natural da Riot (`match_id`, `puuid`), o que torna a ingestão
 *   idempotente pela própria chave (`insert ... on conflict do nothing`);
 * - toda tabela tem `region`: dados e limites da Riot são por região;
 * - `timestamptz` para datas, `numeric(10,2)` para decimais, nomes em snake_case minúsculo.
 *
 * Índices de FK: a coluna FK fica como primeira coluna de um índice único ou composto, que já
 * atende a busca pela chave estrangeira. Ver docs/DECISIONS.md (013).
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

/** Partida. A chave é o `matchId` da Riot, então reingerir a mesma partida não duplica nada. */
export const matches = pgTable(
  "matches",
  {
    matchId: text("match_id").primaryKey(),
    region: text("region").notNull(),
    queueId: integer("queue_id").notNull(),
    /** Patch derivado de `game_version`: "16.10.123" vira "16.10". */
    patch: text("patch").notNull(),
    gameVersion: text("game_version").notNull(),
    durationSeconds: integer("duration_seconds").notNull(),
    startedAt: timestamptz("started_at").notNull(),
    /** 100 (azul) ou 200 (vermelho). */
    winnerTeamId: integer("winner_team_id").notNull(),
    /** Elo médio dos participantes. Preenchido pela ingestão (Fase 2). */
    avgEloScore: numeric("avg_elo_score", { precision: 10, scale: 2 }),
    ingestedAt: timestamptz("ingested_at").notNull().defaultNow(),
  },
  (table) => [index("matches_region_patch_queue_idx").on(table.region, table.patch, table.queueId)],
);

/** Participação de um jogador numa partida. Uma linha por (partida, puuid). */
export const matchParticipants = pgTable(
  "match_participants",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    matchId: text("match_id")
      .notNull()
      .references(() => matches.matchId, { onDelete: "cascade" }),
    region: text("region").notNull(),
    /** Repetido de `matches` para as consultas de agregação por patch sem join. */
    patch: text("patch").notNull(),
    puuid: text("puuid").notNull(),
    teamId: integer("team_id").notNull(),
    championId: integer("champion_id").notNull(),
    /** TOP, JUNGLE, MIDDLE, BOTTOM ou UTILITY. Nulo quando a Riot não informa a posição. */
    role: text("role"),
    /** Ids dos dois feitiços de invocador. */
    spells: integer("spells").array().notNull(),
    /** Runas (árvores principal e secundária, status) como vêm da Riot. */
    runes: jsonb("runes").notNull(),
    /** Itens finais, na ordem item0 a item6 (zero quando o slot está vazio). */
    items: integer("items").array().notNull(),
    /**
     * Ordem de habilidades lida da timeline: uma letra (Q, W, E ou R) por ponto gasto, até o
     * nível 18. Vazio quando a timeline não trouxe pontos do jogador; nulo quando não foi lida.
     */
    skillOrder: text("skill_order"),
    win: boolean("win").notNull(),
  },
  (table) => [
    uniqueIndex("match_participants_match_puuid_uidx").on(table.matchId, table.puuid),
    index("match_participants_puuid_idx").on(table.puuid),
    index("match_participants_meta_idx").on(
      table.region,
      table.patch,
      table.championId,
      table.role,
    ),
  ],
);

/** Jogador conhecido. `puuid` é o id da Riot, usado como chave. */
export const players = pgTable("players", {
  puuid: text("puuid").primaryKey(),
  region: text("region").notNull(),
  /** Riot ID no formato "Nome#TAG", para exibição. */
  riotId: text("riot_id"),
  summonerLevel: integer("summoner_level"),
  lastSeenAt: timestamptz("last_seen_at"),
  /**
   * Menor distância, em saltos, de um jogador semente (0 = veio do LEAGUE-V4). A ingestão só
   * expande jogadores até `maxDepth` em `apps/worker/src/config.ts`, o que limita o crescimento
   * da fila.
   */
  discoveredDepth: integer("discovered_depth").notNull().default(0),
});

/** Rank de um jogador numa fila. Uma linha por (jogador, fila). */
export const playerRanks = pgTable(
  "player_ranks",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    puuid: text("puuid")
      .notNull()
      .references(() => players.puuid, { onDelete: "cascade" }),
    region: text("region").notNull(),
    queue: text("queue").notNull(),
    tier: text("tier").notNull(),
    /** Nulo em Master, Grandmaster e Challenger, que não têm divisão. */
    division: text("division"),
    lp: integer("lp").notNull(),
    wins: integer("wins").notNull(),
    losses: integer("losses").notNull(),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("player_ranks_puuid_queue_uidx").on(table.puuid, table.queue),
    index("player_ranks_ladder_idx").on(table.region, table.queue, table.tier, table.division),
  ],
);

/** Cursor e progresso da ingestão. Uma linha por (região, tipo de trabalho, escopo). */
export const ingestionState = pgTable(
  "ingestion_state",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    region: text("region").notNull(),
    /** Tipo de trabalho, ex.: "ladder_seed" ou "match_ids". */
    kind: text("kind").notNull(),
    /** Escopo do trabalho, ex.: "RANKED_SOLO_5x5:DIAMOND:I" ou um puuid. */
    scope: text("scope").notNull(),
    cursor: text("cursor"),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("ingestion_state_region_kind_scope_uidx").on(table.region, table.kind, table.scope),
  ],
);

/**
 * Estatística de um campeão numa posição, por patch e região (ranqueada solo/duo). Recalculada
 * inteira para cada (região, patch) pela agregação, então reexecutar não duplica linhas.
 */
export const championRoleStats = pgTable(
  "champion_role_stats",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    region: text("region").notNull(),
    patch: text("patch").notNull(),
    /** TOP, JUNGLE, MIDDLE, BOTTOM ou UTILITY. Partidas sem posição ficam de fora. */
    role: text("role").notNull(),
    championId: integer("champion_id").notNull(),
    games: integer("games").notNull(),
    wins: integer("wins").notNull(),
    /** Vitórias / jogos, entre 0 e 1. */
    winRate: numeric("win_rate", { precision: 5, scale: 4 }).notNull(),
    /** Fração dos jogos da posição, no patch e na região, em que o campeão foi escolhido. */
    pickRate: numeric("pick_rate", { precision: 5, scale: 4 }).notNull(),
    /**
     * Limite inferior de Wilson (95%). Nulo abaixo do mínimo de amostra: nesse caso a taxa bruta
     * não serve para ordenar, e o site não deve usá-la.
     */
    wilsonLower: numeric("wilson_lower", { precision: 5, scale: 4 }),
    computedAt: timestamptz("computed_at").notNull().defaultNow(),
  },
  (table) => [
    // Também atende a leitura por (região, patch, posição), sem índice extra.
    uniqueIndex("champion_role_stats_key_uidx").on(
      table.region,
      table.patch,
      table.role,
      table.championId,
    ),
  ],
);

/**
 * Tipos de opção de build e o formato de `ids` em cada um:
 * - `build`: a build em si, runa principal e dois itens completos (do menor id para o maior);
 * - `rune_page`: árvore principal, 4 runas dela, árvore secundária, 2 runas dela e os fragmentos
 *   de ataque, flex e defesa (11 ids, nessa ordem);
 * - `spells`: os dois feitiços, do menor id para o maior;
 * - `boots`: a bota;
 * - `item`: um item completo além dos dois da build;
 * - `skill_order`: os primeiros 13 pontos de habilidade, em ordem (1 Q, 2 W, 3 E, 4 R);
 * - `skill_max`: Q, W e E na ordem em que chegam ao máximo (1 Q, 2 W, 3 E).
 *
 * `skill_order` e `skill_max` são do campeão na posição, não de uma build: ficam com `build` vazio.
 */
export const BUILD_OPTION_KINDS = [
  "build",
  "rune_page",
  "spells",
  "boots",
  "item",
  "skill_order",
  "skill_max",
] as const;

export type BuildOptionKind = (typeof BUILD_OPTION_KINDS)[number];

/**
 * Builds mais usadas por um campeão numa posição, por patch e região, e as runas, feitiços, botas
 * e itens usados com cada uma. Uma build é a runa principal com um par de itens completos que
 * terminaram a partida juntos. Vêm de `match_participants`: a ordem de habilidades vem da timeline,
 * mas não há ordem de compra nem itens iniciais. Como `champion_role_stats`, é recalculada inteira
 * por (região, patch).
 */
export const championBuildOptions = pgTable(
  "champion_build_options",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    region: text("region").notNull(),
    patch: text("patch").notNull(),
    role: text("role").notNull(),
    championId: integer("champion_id").notNull(),
    /**
     * Build a que a opção pertence: runa principal e os dois itens. Na linha `build`, igual a `ids`;
     * vazio na ordem de habilidades, que é do campeão na posição.
     */
    build: integer("build").array().notNull(),
    kind: text("kind").$type<BuildOptionKind>().notNull(),
    /** Ids da opção, no formato do tipo (ver BUILD_OPTION_KINDS). */
    ids: integer("ids").array().notNull(),
    /** Jogos com essa opção. Na linha `build`, os jogos da build; nas outras, os jogos da build com a opção. */
    games: integer("games").notNull(),
    wins: integer("wins").notNull(),
    computedAt: timestamptz("computed_at").notNull().defaultNow(),
  },
  (table) => [
    // O site lê por (região, patch, campeão) e a agregação apaga por (região, patch): os dois
    // usam o começo deste índice.
    uniqueIndex("champion_build_options_key_uidx").on(
      table.region,
      table.patch,
      table.championId,
      table.role,
      table.build,
      table.kind,
      table.ids,
    ),
    check(
      "champion_build_options_kind_check",
      sql`${table.kind} in ('build', 'rune_page', 'spells', 'boots', 'item', 'skill_order', 'skill_max')`,
    ),
  ],
);
