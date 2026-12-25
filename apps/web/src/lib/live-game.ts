import { cache } from "react";
import { RiotApiError, RiotResponseError } from "@lol/riot/errors";
import type { CurrentGameInfoDto, MatchDto } from "@lol/riot/schemas";
import type { RegionId } from "@lol/shared/regions";
import { patchInUse, statsForPatch } from "./meta";
import { ROLE_ORDER } from "./meta-view";
import {
  type ChampionUsage,
  RANKED_FLEX_QUEUE_ID,
  RANKED_FLEX_QUEUE_TYPE,
  RANKED_SOLO_QUEUE_ID,
  RANKED_SOLO_QUEUE_TYPE,
  isRemake,
  rankedFrom,
  recentMatchFrom,
  type RankedSummary,
  type RecentMatch,
  type RiotIdParts,
  normalizeRiotId,
  topChampionsFrom,
} from "./profile";
import {
  isAccountByRiotIdNotFound,
  rejectIfProfileMissing,
  rememberMissingProfile,
} from "./profile-missing";
import { cached, readCache } from "./redis";
import { getLiveBulkRiotClient, getLiveRiotClient } from "./riot";
import { withDeadlineUntil } from "./riot-deadline";
import { countVisitor } from "./visitor-cap";
import { LIVE_BULK_DEADLINE_MS, SCREEN_DEADLINE_MS } from "./visitor-limits";
import { inferTeamRoles, roleDistributionFrom, type Role, type RoleDistribution } from "./roles";

/*
 * Partida ao vivo, dentro da política de desenvolvedor da Riot:
 * - Por padrão, só aparece o que a tela de carregamento do jogo já mostra: campeão, feitiços,
 *   runas, time, Riot ID, banimentos e o elo da fila da partida (solo/duo ou flex).
 * - Estatísticas recentes, maestria e as marcas de cada jogador (duo, sequência, main, autofill...)
 *   não estão no cliente. Ficam atrás de LIVE_GAME_STATS_ENABLED, desligada por padrão (decisões
 *   023 e 024 em docs/DECISIONS.md).
 * - Jogador que esconde a partida (sem PUUID) não é identificado.
 * - Nada é gravado no banco. Só o cache Redis, com validade curta.
 * - A página só fica ligada com LIVE_GAME_ENABLED=true, que deve ficar desligado em produção
 *   até a chave de produção estar aprovada: a chave de desenvolvimento não pode sustentar um
 *   produto público.
 */

/** Partida em andamento muda a cada segundo: cache curto. Ausência de partida também fica 30 s. */
export const LIVE_GAME_CACHE_SECONDS = 30;
/** Elo por jogador muda pouco: cache de cinco minutos. */
export const PLAYER_CACHE_SECONDS = 5 * 60;
/** Riot ID para PUUID (e o contrário) quase não muda: cache de uma hora. */
export const ACCOUNT_CACHE_SECONDS = 60 * 60;
/** Partidas ranqueadas recentes por jogador, na fila da partida. Cada uma custa uma chamada. */
export const LIVE_STATS_MATCH_COUNT = 5;
/** Estatísticas recentes por jogador e fila: cache de dez minutos. */
export const LIVE_STATS_CACHE_SECONDS = 10 * 60;
/** Maestria muda devagar: cache de uma hora. */
export const MASTERY_CACHE_SECONDS = 60 * 60;

export interface LiveParticipant {
  /** Null quando a partida esconde o jogador ou quando é um bot. */
  readonly puuid: string | null;
  readonly teamId: number;
  readonly championId: number;
  readonly bot: boolean;
  /** Riot ID que a própria partida informa. Null para bot, jogador oculto ou formato inesperado. */
  readonly riotId: RiotIdParts | null;
  readonly spellIds: readonly number[];
  /** Runa principal (keystone). */
  readonly keystoneId: number | null;
  /** Árvore de runas secundária. */
  readonly subStyleId: number | null;
}

export interface LiveBan {
  readonly teamId: number;
  readonly championId: number;
}

export interface LiveGame {
  readonly gameId: number;
  readonly gameMode: string;
  /** Id da fila da partida (420 solo/duo, 440 flex...). Null quando a Riot não informa. */
  readonly queueId: number | null;
  /** Início em milissegundos. Zero enquanto a partida está na tela de carregamento. */
  readonly gameStartTimeMs: number;
  readonly participants: readonly LiveParticipant[];
  readonly bans: readonly LiveBan[];
}

/** Elo de cada fila ranqueada. A página escolhe a que corresponde à fila da partida. */
export interface PlayerRanks {
  readonly solo: RankedSummary | null;
  readonly flex: RankedSummary | null;
}

export interface KdaAverage {
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
}

/** Maestria de um campeão. */
export interface MasteryEntry {
  readonly championId: number;
  readonly level: number;
  readonly points: number;
}

/** Uma partida recente, com o que as marcas da partida ao vivo precisam. */
export interface LiveMatchFacts extends RecentMatch {
  /** PUUIDs dos aliados do jogador nessa partida. */
  readonly teammates: readonly string[];
  /** Tropas e monstros abatidos. */
  readonly cs: number | null;
  readonly visionScore: number | null;
  readonly killParticipation: number | null;
  readonly soloKills: number | null;
  /** Abates e assistências nos primeiros minutos. */
  readonly earlyTakedowns: number | null;
  /** Participou de abate antes de a selva nascer. Null quando a Riot não informou. */
  readonly invaded: boolean | null;
  readonly summonerLevel: number | null;
}

/** Resumo das partidas ranqueadas recentes de um jogador. */
export interface PlayerStats {
  readonly games: number;
  readonly wins: number;
  /** Resultado de cada partida, da mais recente para a mais antiga (true é vitória). */
  readonly results: readonly boolean[];
  /** Médias de abates, mortes e assistências. Null quando nenhuma partida traz esses dados. */
  readonly average: KdaAverage | null;
  /** Campeões jogados, do mais jogado para o menos jogado. */
  readonly champions: readonly ChampionUsage[];
  /** Posição mais jogada (TOP, JUNGLE, MIDDLE, BOTTOM ou UTILITY), ou null. */
  readonly mainPosition: string | null;
  readonly mainPositionGames: number;
  /** Partidas jogadas no mesmo time, por PUUID do aliado. */
  readonly teammates: Readonly<Record<string, number>>;
  readonly csPerMinute: number | null;
  readonly visionPerMinute: number | null;
  readonly killParticipation: number | null;
  readonly soloKills: number | null;
  readonly earlyTakedowns: number | null;
  /** Partidas com abate antes de a selva nascer, entre as que trazem essa métrica. */
  readonly invadeGames: number;
  readonly invadeSample: number;
  /** Nível da conta na partida mais recente. */
  readonly summonerLevel: number | null;
}

/** Qual elo a partida mostra: o da fila da própria partida, como o cliente faz. */
export type RankKind = "solo" | "flex";

export function rankKindFor(queueId: number | null): RankKind | null {
  if (queueId === RANKED_SOLO_QUEUE_ID) return "solo";
  if (queueId === RANKED_FLEX_QUEUE_ID) return "flex";
  return null;
}

/**
 * Fila das estatísticas recentes: a da própria partida, quando ranqueada. Em outras filas (normal,
 * ARAM), a solo/duo, que é a referência de nível do jogador.
 */
export function statsQueueFor(queueId: number | null): number {
  return rankKindFor(queueId) === null ? RANKED_SOLO_QUEUE_ID : (queueId ?? RANKED_SOLO_QUEUE_ID);
}

export interface ResolvedAccount {
  readonly puuid: string;
  readonly riotId: RiotIdParts;
}

/** Liga a página. Vem de variável de ambiente, desligada por padrão. */
export function isLiveGameEnabled(): boolean {
  return process.env.LIVE_GAME_ENABLED === "true";
}

/**
 * Liga as estatísticas, a maestria e as marcas de cada jogador. Ficam fora do que o cliente mostra,
 * então é uma decisão à parte da página: desligada por padrão e nunca em produção sem a aprovação
 * da Riot.
 */
export function isLiveStatsEnabled(): boolean {
  return process.env.LIVE_GAME_STATS_ENABLED === "true";
}

/** "Nome#TAG" em partes. O Riot ID não aceita "#" no nome, então o separador é o último "#". */
export function splitRiotId(value: string | null | undefined): RiotIdParts | null {
  if (!value) return null;
  const hash = value.lastIndexOf("#");
  const gameName = value.slice(0, hash).trim();
  const tagLine = value.slice(hash + 1).trim();
  if (hash < 0 || gameName === "" || tagLine === "") return null;
  return { gameName, tagLine };
}

/** Converte a resposta do SPECTATOR-V5 no formato da página. */
export function toLiveGame(info: CurrentGameInfoDto): LiveGame {
  return {
    gameId: info.gameId,
    gameMode: info.gameMode,
    queueId: info.gameQueueConfigId ?? null,
    gameStartTimeMs: info.gameStartTime,
    participants: info.participants.map((participant) => {
      const hidden = participant.bot || !participant.puuid;
      return {
        puuid: participant.puuid ?? null,
        teamId: participant.teamId,
        championId: participant.championId,
        bot: participant.bot,
        riotId: hidden ? null : splitRiotId(participant.riotId),
        spellIds: [participant.spell1Id, participant.spell2Id].filter(
          (id): id is number => id !== undefined,
        ),
        keystoneId: participant.perks?.perkIds[0] ?? null,
        subStyleId: participant.perks?.perkSubStyle ?? null,
      };
    }),
    // A Riot manda -1 quando o time não baniu naquela vez.
    bans: (info.bannedChampions ?? [])
      .filter((ban) => ban.championId > 0)
      .map((ban) => ({ teamId: ban.teamId, championId: ban.championId })),
  };
}

/** Prazo da conta e da partida ativa, o mesmo para a renderização atual. */
const liveUserUntil = cache(() => Date.now() + SCREEN_DEADLINE_MS);
const liveBulkUntil = cache(() => Date.now() + LIVE_BULK_DEADLINE_MS);

function accountCacheKey(region: RegionId, gameName: string, tagLine: string): string {
  const id = normalizeRiotId(gameName, tagLine);
  return `account:v2:${region}:${id.gameName}#${id.tagLine}`;
}

function liveGameCacheKey(region: RegionId, puuid: string): string {
  return `live-game:v2:${region}:${puuid}`;
}

/** Riot ID para PUUID, com cache. Conta inexistente vira RiotApiError 404. */
export const resolveAccount = cache(
  async (region: RegionId, gameName: string, tagLine: string): Promise<ResolvedAccount> => {
    // A chave ignora maiúsculas, como a própria Riot. O valor guarda o nome oficial.
    const id = normalizeRiotId(gameName, tagLine);
    const key = accountCacheKey(region, id.gameName, id.tagLine);
    const hit = await readCache<ResolvedAccount>(key);
    if (hit !== undefined) {
      const liveHit = await readCache<LiveGame | null>(liveGameCacheKey(region, hit.puuid));
      if (liveHit === undefined) await countVisitor("live");
      return hit;
    }
    await rejectIfProfileMissing(region, id.gameName, id.tagLine);
    await countVisitor("live");
    return cached(key, ACCOUNT_CACHE_SECONDS, async () => {
      try {
        const account = await withDeadlineUntil(liveUserUntil(), () =>
          getLiveRiotClient().getAccountByRiotId({
            region,
            gameName: id.gameName,
            tagLine: id.tagLine,
            priority: "user",
          }),
        );
        return {
          puuid: account.puuid,
          riotId: { gameName: account.gameName, tagLine: account.tagLine },
        };
      } catch (error) {
        if (isAccountByRiotIdNotFound(error)) {
          await rememberMissingProfile(region, id.gameName, id.tagLine);
        }
        throw error;
      }
    });
  },
);

/**
 * Partida em andamento do jogador, ou null quando ele não está em uma. O null também fica no
 * cache por 30 s, para uma visita repetida não chamar a Riot de novo. A chave tem versão: o
 * formato antigo não trazia feitiços, runas nem banimentos.
 */
export function findLiveGame(region: RegionId, puuid: string): Promise<LiveGame | null> {
  return cached<LiveGame | null>(
    liveGameCacheKey(region, puuid),
    LIVE_GAME_CACHE_SECONDS,
    async () => {
      try {
        const info = await withDeadlineUntil(liveUserUntil(), () =>
          getLiveRiotClient().getActiveGameByPuuid({
            region,
            puuid,
            priority: "user",
          }),
        );
        return toLiveGame(info);
      } catch (error) {
        if (error instanceof RiotApiError && error.status === 404) return null;
        throw error;
      }
    },
  );
}

/**
 * Riot ID de um PUUID, para quando a partida não informa. A partida costuma informar, então esta
 * chamada fica de reserva.
 */
export function loadRiotId(region: RegionId, puuid: string): Promise<RiotIdParts> {
  return cached(`riot-id:v1:${region}:${puuid}`, ACCOUNT_CACHE_SECONDS, async () => {
    const account = await withDeadlineUntil(liveBulkUntil(), () =>
      getLiveBulkRiotClient().getAccountByPuuid({ region, puuid, priority: "user-bulk" }),
    );
    return { gameName: account.gameName, tagLine: account.tagLine };
  });
}

/** Elo solo/duo e flex de um participante, com cache de cinco minutos. */
export function loadPlayerRanks(region: RegionId, puuid: string): Promise<PlayerRanks> {
  return cached(`live-ranks:v1:${region}:${puuid}`, PLAYER_CACHE_SECONDS, async () => {
    const entries = await withDeadlineUntil(liveBulkUntil(), () =>
      getLiveBulkRiotClient().getLeagueEntriesByPuuid({
        region,
        puuid,
        priority: "user-bulk",
      }),
    );
    return {
      solo: rankedFrom(entries, RANKED_SOLO_QUEUE_TYPE),
      flex: rankedFrom(entries, RANKED_FLEX_QUEUE_TYPE),
    };
  });
}

/** Maestria de todos os campeões do jogador, com mais pontos primeiro. Cache de uma hora. */
export function loadMasteries(region: RegionId, puuid: string): Promise<MasteryEntry[]> {
  return cached(`live-mastery:v1:${region}:${puuid}`, MASTERY_CACHE_SECONDS, async () => {
    const masteries = await withDeadlineUntil(liveBulkUntil(), () =>
      getLiveBulkRiotClient().getChampionMasteries({
        region,
        puuid,
        priority: "user-bulk",
      }),
    );
    return masteries
      .map((mastery) => ({
        championId: mastery.championId,
        level: mastery.championLevel,
        points: mastery.championPoints,
      }))
      .sort((a, b) => b.points - a.points);
  });
}

/** Resume a partida do jogador com os dados das marcas, ou devolve null se ele não estiver nela. */
export function liveMatchFactsFrom(match: MatchDto, puuid: string): LiveMatchFacts | null {
  const base = recentMatchFrom(match, puuid);
  const participant = match.info.participants.find((item) => item.puuid === puuid);
  if (base === null || participant === undefined) return null;

  const challenges = participant.challenges;
  const minions = participant.totalMinionsKilled;
  const beforeSpawn = challenges?.takedownsBeforeJungleMinionSpawn;
  return {
    ...base,
    teammates: match.info.participants
      .filter((item) => item.teamId === participant.teamId && item.puuid !== puuid)
      .map((item) => item.puuid),
    cs: minions === undefined ? null : minions + (participant.neutralMinionsKilled ?? 0),
    visionScore: participant.visionScore ?? null,
    killParticipation: challenges?.killParticipation ?? null,
    soloKills: challenges?.soloKills ?? null,
    earlyTakedowns: challenges?.takedownsFirstXMinutes ?? null,
    invaded: beforeSpawn === undefined ? null : beforeSpawn > 0,
    summonerLevel: participant.summonerLevel ?? null,
  };
}

function averageOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Valor por minuto, somando todas as partidas que trazem o valor. */
function perMinute(
  matches: readonly LiveMatchFacts[],
  pick: (match: LiveMatchFacts) => number | null,
): number | null {
  let total = 0;
  let minutes = 0;
  for (const match of matches) {
    const value = pick(match);
    if (value === null) continue;
    total += value;
    minutes += match.durationSeconds / 60;
  }
  return minutes === 0 ? null : total / minutes;
}

function present<T>(values: readonly (T | null)[]): T[] {
  return values.filter((value): value is T => value !== null);
}

/** Posição mais jogada. Empate fica com a mais recente, porque a lista chega do mais novo. */
function mainPositionOf(
  matches: readonly RecentMatch[],
): { position: string; games: number } | null {
  const counts = new Map<string, number>();
  for (const match of matches) {
    if (match.position === null) continue;
    counts.set(match.position, (counts.get(match.position) ?? 0) + 1);
  }
  let best: { position: string; games: number } | null = null;
  for (const [position, games] of counts) {
    if (best === null || games > best.games) best = { position, games };
  }
  return best;
}

/** Resume as partidas (mais recentes primeiro). Remakes ficam de fora. Lista vazia dá zeros. */
export function summarizeStats(all: readonly LiveMatchFacts[]): PlayerStats {
  const matches = all.filter((match) => !isRemake(match));

  const kdas = matches.flatMap((match) =>
    match.kills !== null && match.deaths !== null && match.assists !== null
      ? [{ kills: match.kills, deaths: match.deaths, assists: match.assists }]
      : [],
  );
  const kills = averageOf(kdas.map((kda) => kda.kills));
  const deaths = averageOf(kdas.map((kda) => kda.deaths));
  const assists = averageOf(kdas.map((kda) => kda.assists));

  const teammates: Record<string, number> = {};
  for (const match of matches) {
    for (const teammate of match.teammates) teammates[teammate] = (teammates[teammate] ?? 0) + 1;
  }

  const invadeKnown = present(matches.map((match) => match.invaded));
  const position = mainPositionOf(matches);

  return {
    games: matches.length,
    wins: matches.filter((match) => match.win).length,
    results: matches.map((match) => match.win),
    average:
      kills === null || deaths === null || assists === null ? null : { kills, deaths, assists },
    champions: topChampionsFrom(matches, matches.length),
    mainPosition: position?.position ?? null,
    mainPositionGames: position?.games ?? 0,
    teammates,
    csPerMinute: perMinute(matches, (match) => match.cs),
    visionPerMinute: perMinute(matches, (match) => match.visionScore),
    killParticipation: averageOf(present(matches.map((match) => match.killParticipation))),
    soloKills: averageOf(present(matches.map((match) => match.soloKills))),
    earlyTakedowns: averageOf(present(matches.map((match) => match.earlyTakedowns))),
    invadeGames: invadeKnown.filter(Boolean).length,
    invadeSample: invadeKnown.length,
    summonerLevel: all.find((match) => match.summonerLevel !== null)?.summonerLevel ?? null,
  };
}

/**
 * Uma partida por requisição: dois jogadores em duo compartilham partidas recentes, e a segunda
 * busca reaproveita a primeira em vez de gastar outra chamada.
 */
const getMatchOnce = cache((region: RegionId, matchId: string) =>
  withDeadlineUntil(liveBulkUntil(), () =>
    getLiveBulkRiotClient().getMatch({ region, matchId, priority: "user-bulk" }),
  ),
);

/**
 * Partidas ranqueadas recentes do jogador na fila dada, com cache de dez minutos por jogador e
 * fila. Uma chamada lista os ids e uma busca cada partida. 404 e resposta fora do formato ficam
 * de fora. Falha passageira (429, ocupado, prazo, rede, 5xx) derruba as estatísticas e não grava.
 */
export function loadRecentStats(
  region: RegionId,
  puuid: string,
  queueId: number,
): Promise<PlayerStats> {
  return cached(
    `live-stats:v2:${region}:${puuid}:${queueId}`,
    LIVE_STATS_CACHE_SECONDS,
    async () => {
      const matchIds = await withDeadlineUntil(liveBulkUntil(), () =>
        getLiveBulkRiotClient().getMatchIds({
          region,
          puuid,
          queue: queueId,
          type: "ranked",
          count: LIVE_STATS_MATCH_COUNT,
          priority: "user-bulk",
        }),
      );

      const settled = await Promise.allSettled(
        matchIds.map((matchId) => getMatchOnce(region, matchId)),
      );

      const matches: LiveMatchFacts[] = [];
      for (const result of settled) {
        if (result.status === "rejected") {
          if (!isPermanentMatchFailure(result.reason)) throw result.reason;
          continue;
        }
        const match = liveMatchFactsFrom(result.value, puuid);
        if (match !== null) matches.push(match);
      }

      matches.sort((a, b) => b.playedAtMs - a.playedAtMs);
      return summarizeStats(matches);
    },
  );
}

/** Partida que a Riot não vai entregar numa nova tentativa: não existe ou veio fora do formato. */
function isPermanentMatchFailure(error: unknown): boolean {
  if (error instanceof RiotResponseError) return true;
  return error instanceof RiotApiError && error.status === 404;
}

/**
 * Distribuição de posições por campeão no patch em uso na região, para estimar quem joga
 * onde. Sem banco ou sem dados, devolve vazio e a estimativa usa só os feitiços.
 */
export async function loadRoleDistribution(region: RegionId): Promise<RoleDistribution> {
  try {
    const inUse = await patchInUse(region);
    if (inUse === null) return new Map();
    return roleDistributionFrom(await statsForPatch(inUse.patch, region));
  } catch (error) {
    console.warn("Meta indisponível; posições estimadas só pelos feitiços.", { region, error });
    return new Map();
  }
}

export interface LiveSlot {
  readonly participant: LiveParticipant;
  /** Posição estimada. Null fora do Summoner's Rift ou com time incompleto. */
  readonly role: Role | null;
}

export interface LiveTeam {
  readonly teamId: number;
  /** Jogadores do topo ao suporte, quando a posição é conhecida. */
  readonly slots: readonly LiveSlot[];
  readonly bans: readonly number[];
}

function roleOrder(role: Role | null): number {
  return role === null ? ROLE_ORDER.length : ROLE_ORDER.indexOf(role);
}

/** Times em ordem de id (azul 100, depois vermelho 200), com a posição estimada de cada jogador. */
export function teamsOf(game: LiveGame, distribution: RoleDistribution): LiveTeam[] {
  const byTeam = new Map<number, LiveParticipant[]>();
  for (const participant of game.participants) {
    const list = byTeam.get(participant.teamId) ?? [];
    list.push(participant);
    byTeam.set(participant.teamId, list);
  }

  // Só o modo clássico (Summoner's Rift) tem posições.
  const hasRoles = game.gameMode === "CLASSIC";
  return [...byTeam.entries()]
    .sort(([a], [b]) => a - b)
    .map(([teamId, participants]) => {
      const roles = hasRoles
        ? inferTeamRoles(
            participants.map((participant) => ({
              championId: participant.championId,
              spellIds: participant.spellIds,
            })),
            distribution,
          )
        : participants.map(() => null);
      const slots = participants
        .map((participant, index) => ({ participant, role: roles[index] ?? null }))
        .sort((a, b) => roleOrder(a.role) - roleOrder(b.role));
      return {
        teamId,
        slots,
        bans: game.bans.filter((ban) => ban.teamId === teamId).map((ban) => ban.championId),
      };
    });
}
