/**
 * Schemas Zod das respostas da Riot que o projeto usa. Só os campos necessários estão listados:
 * o Zod descarta as chaves extras, então um campo novo na Riot não quebra o parser.
 * Campos opcionais refletem diferenças entre versões da API (ex.: `summonerId` e `puuid`).
 */
import { z } from "zod";
import { TIERS, APEX_TIERS } from "@lol/shared/tiers";

export const DIVISIONS = ["I", "II", "III", "IV"] as const;

/** ACCOUNT-V1 (roteamento regional). */
export const accountSchema = z.object({
  puuid: z.string().min(1),
  gameName: z.string(),
  tagLine: z.string(),
});
export type AccountDto = z.infer<typeof accountSchema>;

/** SUMMONER-V4 (plataforma). */
export const summonerSchema = z.object({
  puuid: z.string().min(1),
  profileIconId: z.number().int(),
  revisionDate: z.number().int(),
  summonerLevel: z.number().int(),
  id: z.string().optional(),
  accountId: z.string().optional(),
  name: z.string().optional(),
});
export type SummonerDto = z.infer<typeof summonerSchema>;

/** LEAGUE-V4: entrada de elo com divisão (`entries/by-puuid` e `entries/{queue}/{tier}/{div}`). */
export const leagueEntrySchema = z.object({
  queueType: z.string(),
  tier: z.enum(TIERS),
  rank: z.enum(DIVISIONS).optional(),
  leaguePoints: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  puuid: z.string().optional(),
  summonerId: z.string().optional(),
  leagueId: z.string().optional(),
  hotStreak: z.boolean().optional(),
  veteran: z.boolean().optional(),
  freshBlood: z.boolean().optional(),
  inactive: z.boolean().optional(),
});
export type LeagueEntryDto = z.infer<typeof leagueEntrySchema>;

/**
 * Entradas de liga de um jogador (`entries/by-puuid`). Uma entrada que não casa com o schema (um
 * elo novo, por exemplo) é descartada, em vez de derrubar a resposta inteira. Perfil e partida
 * ao vivo só usam a solo/duo, então perder uma entrada de outra fila não afeta a exibição.
 */
export const leagueEntriesByPuuidSchema = z.array(z.unknown()).transform((items) =>
  items.flatMap((item) => {
    const parsed = leagueEntrySchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  }),
);

/** LEAGUE-V4: lista de Master, Grandmaster e Challenger (`*leagues/by-queue/{queue}`). */
export const apexLeagueSchema = z.object({
  // A resposta real de masterleagues (validada em 2026-12-05) não traz leagueId no topo.
  leagueId: z.string().optional(),
  tier: z.enum(APEX_TIERS),
  queue: z.string(),
  name: z.string().optional(),
  entries: z.array(
    z.object({
      puuid: z.string().optional(),
      summonerId: z.string().optional(),
      summonerName: z.string().optional(),
      leaguePoints: z.number().int(),
      rank: z.enum(DIVISIONS).optional(),
      wins: z.number().int(),
      losses: z.number().int(),
      hotStreak: z.boolean().optional(),
      veteran: z.boolean().optional(),
      freshBlood: z.boolean().optional(),
      inactive: z.boolean().optional(),
    }),
  ),
});
export type ApexLeagueDto = z.infer<typeof apexLeagueSchema>;

/** MATCH-V5: lista de ids de partidas. */
export const matchIdsSchema = z.array(z.string().min(1));

const perkSelectionSchema = z.object({
  perk: z.number().int(),
  var1: z.number().int(),
  var2: z.number().int(),
  var3: z.number().int(),
});

const perkStyleSchema = z.object({
  description: z.string(),
  style: z.number().int(),
  selections: z.array(perkSelectionSchema),
});

/** Runas: `styles[0]` é a árvore principal (keystone em `selections[0]`), `styles[1]` a secundária. */
const perksSchema = z.object({
  statPerks: z.object({
    defense: z.number().int(),
    flex: z.number().int(),
    offense: z.number().int(),
  }),
  styles: z.array(perkStyleSchema),
});

/**
 * Campos que só a análise da partida ao vivo lê. Um valor ausente ou fora do formato vira
 * undefined, em vez de rejeitar a partida: a ingestão do worker não depende deles.
 */
const optionalInt = z.number().int().optional().catch(undefined);
const optionalMetric = z.number().optional().catch(undefined);

/**
 * `challenges` da MATCH-V5: métricas calculadas pela Riot. Nem toda partida traz todas (as de
 * vantagem na rota faltam para suporte, por exemplo), então todas são opcionais.
 */
const challengesSchema = z.object({
  /** Abates e assistências antes de os monstros da selva nascerem: luta de invasão no nível 1. */
  takedownsBeforeJungleMinionSpawn: optionalMetric,
  /** Abates sem ajuda de aliados. */
  soloKills: optionalMetric,
  /** Abates e assistências nos primeiros minutos de partida. */
  takedownsFirstXMinutes: optionalMetric,
  /** Fração dos abates do time em que o jogador participou (0 a 1). */
  killParticipation: optionalMetric,
  visionScorePerMinute: optionalMetric,
});

const participantRawSchema = z.object({
  puuid: z.string().min(1),
  teamId: z.number().int(),
  championId: z.number().int(),
  championName: z.string().optional(),
  teamPosition: z.string().optional(),
  individualPosition: z.string().optional(),
  lane: z.string().optional(),
  role: z.string().optional(),
  win: z.boolean(),
  // Usados pelo perfil (K/D/A). Opcionais para uma partida sem eles não derrubar a ingestão.
  kills: z.number().int().optional(),
  deaths: z.number().int().optional(),
  assists: z.number().int().optional(),
  summoner1Id: z.number().int(),
  summoner2Id: z.number().int(),
  item0: z.number().int(),
  item1: z.number().int(),
  item2: z.number().int(),
  item3: z.number().int(),
  item4: z.number().int(),
  item5: z.number().int(),
  item6: z.number().int(),
  perks: perksSchema,
  totalMinionsKilled: optionalInt,
  neutralMinionsKilled: optionalInt,
  visionScore: optionalInt,
  /** Nível da conta na época da partida. */
  summonerLevel: optionalInt,
  challenges: challengesSchema.optional().catch(undefined),
});

/** Participante com os itens achatados em `items` (a Riot manda `item0`...`item6`). */
export const matchParticipantSchema = participantRawSchema.transform(
  ({ item0, item1, item2, item3, item4, item5, item6, ...participant }) => ({
    ...participant,
    items: [item0, item1, item2, item3, item4, item5, item6],
  }),
);
export type MatchParticipantDto = z.infer<typeof matchParticipantSchema>;

const teamSchema = z.object({
  teamId: z.number().int(),
  win: z.boolean(),
  bans: z.array(z.object({ championId: z.number().int(), pickTurn: z.number().int() })),
});

/** MATCH-V5: detalhe da partida (só os campos persistidos pelo projeto). */
export const matchSchema = z.object({
  metadata: z.object({
    matchId: z.string().min(1),
    dataVersion: z.string(),
    participants: z.array(z.string()),
  }),
  info: z.object({
    gameCreation: z.number().int(),
    gameDuration: z.number().int(),
    gameEndTimestamp: z.number().int().optional(),
    gameId: z.number().int(),
    gameMode: z.string(),
    gameType: z.string(),
    gameVersion: z.string(),
    mapId: z.number().int(),
    platformId: z.string(),
    queueId: z.number().int(),
    participants: z.array(matchParticipantSchema),
    teams: z.array(teamSchema),
  }),
});
export type MatchDto = z.infer<typeof matchSchema>;

/** Um ponto de habilidade gasto. `skillSlot`: 1 Q, 2 W, 3 E, 4 R. EVOLVE é evolução, não ponto. */
const skillLevelUpSchema = z.object({
  type: z.literal("SKILL_LEVEL_UP"),
  timestamp: z.number(),
  participantId: z.number().int().min(1).max(10),
  skillSlot: z.number().int().min(1).max(4),
  levelUpType: z.string(),
});
export type SkillLevelUpDto = z.infer<typeof skillLevelUpSchema>;

/**
 * MATCH-V5 timeline: só os pontos de habilidade de cada participante. Os demais eventos e os
 * quadros por minuto são descartados na leitura; um evento fora do formato é ignorado sem
 * derrubar a partida. `participantId` segue a ordem de `metadata.participants` (1 a 10).
 */
export const matchTimelineSchema = z
  .object({
    metadata: z.object({
      matchId: z.string().min(1),
      participants: z.array(z.string()),
    }),
    info: z.object({
      frames: z.array(z.object({ events: z.array(z.unknown()) })),
    }),
  })
  .transform(({ metadata, info }) => ({
    matchId: metadata.matchId,
    participants: metadata.participants,
    skillLevelUps: info.frames.flatMap((frame) =>
      frame.events.flatMap((event) => {
        const parsed = skillLevelUpSchema.safeParse(event);
        return parsed.success ? [parsed.data] : [];
      }),
    ),
  }));
export type MatchTimelineDto = z.infer<typeof matchTimelineSchema>;

/**
 * SPECTATOR-V5: partida em andamento (plataforma). Só os campos que a página usa. O bloco
 * `observers.encryptionKey` não está listado de propósito: o Zod descarta, e a chave não sai
 * do servidor.
 */
/** Runas na partida ao vivo: `perkIds[0]` é a keystone; estilos principal e secundário. */
const currentGamePerksSchema = z.object({
  perkIds: z.array(z.number().int()),
  perkStyle: z.number().int(),
  perkSubStyle: z.number().int(),
});

const currentGameParticipantSchema = z.object({
  puuid: z.string().nullish(),
  teamId: z.number().int(),
  championId: z.number().int(),
  bot: z.boolean(),
  // Os campos abaixo são os que a tela de carregamento do jogo mostra. Fora do formato, viram
  // undefined e a página mostra a partida sem eles.
  /** Riot ID no formato "Nome#TAG". */
  riotId: z.string().nullish().catch(undefined),
  spell1Id: optionalInt,
  spell2Id: optionalInt,
  perks: currentGamePerksSchema.optional().catch(undefined),
});

const bannedChampionSchema = z.object({
  championId: z.number().int(),
  teamId: z.number().int(),
  pickTurn: z.number().int(),
});

export const currentGameInfoSchema = z.object({
  gameId: z.number().int(),
  gameMode: z.string(),
  gameType: z.string(),
  gameStartTime: z.number().int(),
  /** Segundos de partida no momento da consulta. */
  gameLength: optionalInt,
  gameQueueConfigId: z.number().int().optional(),
  participants: z.array(currentGameParticipantSchema),
  bannedChampions: z.array(bannedChampionSchema).optional().catch(undefined),
});
export type CurrentGameInfoDto = z.infer<typeof currentGameInfoSchema>;

/** CHAMPION-MASTERY-V4: maestria de um campeão (plataforma). */
export const championMasterySchema = z.object({
  championId: z.number().int(),
  championLevel: z.number().int(),
  championPoints: z.number().int(),
  lastPlayTime: z.number().int().optional(),
});
export type ChampionMasteryDto = z.infer<typeof championMasterySchema>;

/** Lista de maestrias. Uma entrada fora do formato é descartada, como nas entradas de liga. */
export const championMasteriesSchema = z.array(z.unknown()).transform((items) =>
  items.flatMap((item) => {
    const parsed = championMasterySchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  }),
);
