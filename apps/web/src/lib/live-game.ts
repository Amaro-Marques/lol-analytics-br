import { RiotApiError } from "@lol/riot/errors";
import type { CurrentGameInfoDto } from "@lol/riot/schemas";
import type { RegionId } from "@lol/shared/regions";
import { getRiotClient } from "./riot";
import {
  type ChampionUsage,
  RANKED_FLEX_QUEUE_ID,
  RANKED_FLEX_QUEUE_TYPE,
  RANKED_SOLO_QUEUE_ID,
  RANKED_SOLO_QUEUE_TYPE,
  rankedFrom,
  recentMatchFrom,
  type RankedSummary,
  type RecentMatch,
  type RiotIdParts,
  topChampionsFrom,
} from "./profile";
import { cached } from "./redis";

/*
 * Partida ao vivo, dentro da política de desenvolvedor da Riot:
 * - Por padrão, só aparece o que o próprio cliente da partida já mostra: campeão, time, Riot ID e o
 *   elo da fila da partida (solo/duo ou flex).
 * - Estatísticas recentes (taxa de vitória, K/M/A, campeão e posição) não estão no cliente. Ficam
 *   atrás de LIVE_GAME_STATS_ENABLED, desligada por padrão (decisão 023 em docs/DECISIONS.md).
 * - Jogador que esconde a partida (sem PUUID) não é identificado.
 * - Nada é gravado no banco. Só o cache Redis, com validade curta.
 * - A página só fica ligada com LIVE_GAME_ENABLED=true, que deve ficar desligado em produção
 *   até a chave de produção estar aprovada: a chave de desenvolvimento não pode sustentar um
 *   produto público.
 */

/** Partida em andamento muda a cada segundo: cache curto. Ausência de partida também fica 30 s. */
export const LIVE_GAME_CACHE_SECONDS = 30;
/** Riot ID e elo por jogador mudam pouco: cache de cinco minutos. */
export const PLAYER_CACHE_SECONDS = 5 * 60;
/** Riot ID para PUUID quase não muda: cache de uma hora. */
export const ACCOUNT_CACHE_SECONDS = 60 * 60;
/** Partidas ranqueadas recentes por jogador, na fila da partida. Cada uma custa uma chamada. */
export const LIVE_STATS_MATCH_COUNT = 5;
/** Estatísticas recentes por jogador e fila: cache de dez minutos. */
export const LIVE_STATS_CACHE_SECONDS = 10 * 60;

export interface LiveParticipant {
  /** Null quando a partida esconde o jogador ou quando é um bot. */
  readonly puuid: string | null;
  readonly teamId: number;
  readonly championId: number;
  readonly bot: boolean;
}

export interface LiveGame {
  readonly gameId: number;
  readonly gameMode: string;
  /** Id da fila da partida (420 solo/duo, 440 flex...). Null quando a Riot não informa. */
  readonly queueId: number | null;
  /** Início em milissegundos. O tempo decorrido é calculado na hora da renderização. */
  readonly gameStartTimeMs: number;
  readonly participants: readonly LiveParticipant[];
}

/** Elo de cada fila ranqueada. A página escolhe a que corresponde à fila da partida. */
export interface PlayerRanks {
  readonly solo: RankedSummary | null;
  readonly flex: RankedSummary | null;
}

export interface PlayerIdentity {
  readonly riotId: RiotIdParts;
  readonly ranks: PlayerRanks;
}

export interface KdaAverage {
  readonly kills: number;
  readonly deaths: number;
  readonly assists: number;
}

/** Resumo das partidas ranqueadas recentes de um jogador, na fila da partida ao vivo. */
export interface PlayerStats {
  readonly games: number;
  readonly wins: number;
  /** Médias de abates, mortes e assistências. Null quando nenhuma partida traz esses dados. */
  readonly average: KdaAverage | null;
  readonly topChampion: ChampionUsage | null;
  /** Posição mais jogada (TOP, JUNGLE, MIDDLE, BOTTOM ou UTILITY), ou null. */
  readonly mainPosition: string | null;
}

/** Qual elo a partida mostra: o da fila da própria partida, como o cliente faz. */
export type RankKind = "solo" | "flex";

export function rankKindFor(queueId: number | null): RankKind | null {
  if (queueId === RANKED_SOLO_QUEUE_ID) return "solo";
  if (queueId === RANKED_FLEX_QUEUE_ID) return "flex";
  return null;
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
 * Liga as estatísticas recentes de cada jogador. Fica fora do que o cliente mostra, então é uma
 * decisão à parte da página: desligada por padrão e nunca em produção sem a aprovação da Riot.
 */
export function isLiveStatsEnabled(): boolean {
  return process.env.LIVE_GAME_STATS_ENABLED === "true";
}

/** Converte a resposta do SPECTATOR-V5 no formato da página. */
export function toLiveGame(info: CurrentGameInfoDto): LiveGame {
  return {
    gameId: info.gameId,
    gameMode: info.gameMode,
    queueId: info.gameQueueConfigId ?? null,
    gameStartTimeMs: info.gameStartTime,
    participants: info.participants.map((participant) => ({
      puuid: participant.puuid ?? null,
      teamId: participant.teamId,
      championId: participant.championId,
      bot: participant.bot,
    })),
  };
}

/** Riot ID para PUUID, com cache. Conta inexistente vira RiotApiError 404. */
export function resolveAccount(
  region: RegionId,
  gameName: string,
  tagLine: string,
): Promise<ResolvedAccount> {
  return cached(`account:${region}:${gameName}#${tagLine}`, ACCOUNT_CACHE_SECONDS, async () => {
    const account = await getRiotClient().getAccountByRiotId({
      region,
      gameName,
      tagLine,
      priority: "user",
    });
    return {
      puuid: account.puuid,
      riotId: { gameName: account.gameName, tagLine: account.tagLine },
    };
  });
}

/**
 * Partida em andamento do jogador, ou null quando ele não está em uma. O null também fica no
 * cache por 30 s, para uma visita repetida não chamar a Riot de novo.
 */
export function findLiveGame(region: RegionId, puuid: string): Promise<LiveGame | null> {
  return cached<LiveGame | null>(
    `live-game:${region}:${puuid}`,
    LIVE_GAME_CACHE_SECONDS,
    async () => {
      try {
        const info = await getRiotClient().getActiveGameByPuuid({
          region,
          puuid,
          priority: "user",
        });
        return toLiveGame(info);
      } catch (error) {
        if (error instanceof RiotApiError && error.status === 404) return null;
        throw error;
      }
    },
  );
}

/**
 * Riot ID e elo (solo/duo e flex) de um participante, com cache de cinco minutos. A chave tem
 * versão: o formato antigo (só solo/duo) não pode ser lido depois desta mudança.
 */
export function loadPlayerIdentity(region: RegionId, puuid: string): Promise<PlayerIdentity> {
  return cached(`live-player:v2:${region}:${puuid}`, PLAYER_CACHE_SECONDS, async () => {
    const riot = getRiotClient();
    const [account, entries] = await Promise.all([
      riot.getAccountByPuuid({ region, puuid, priority: "user" }),
      riot.getLeagueEntriesByPuuid({ region, puuid, priority: "user" }),
    ]);
    return {
      riotId: { gameName: account.gameName, tagLine: account.tagLine },
      ranks: {
        solo: rankedFrom(entries, RANKED_SOLO_QUEUE_TYPE),
        flex: rankedFrom(entries, RANKED_FLEX_QUEUE_TYPE),
      },
    };
  });
}

function averageOf(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Posição mais jogada. Empate fica com a mais recente, porque a lista chega do mais novo. */
function mainPositionOf(matches: readonly RecentMatch[]): string | null {
  const counts = new Map<string, number>();
  for (const match of matches) {
    if (match.position === null) continue;
    counts.set(match.position, (counts.get(match.position) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [position, count] of counts) {
    if (count > bestCount) {
      best = position;
      bestCount = count;
    }
  }
  return best;
}

/** Resume as partidas (mais recentes primeiro). Lista vazia dá zeros e nulos. */
export function summarizeStats(matches: readonly RecentMatch[]): PlayerStats {
  const kdas = matches.flatMap((match) =>
    match.kills !== null && match.deaths !== null && match.assists !== null
      ? [{ kills: match.kills, deaths: match.deaths, assists: match.assists }]
      : [],
  );
  return {
    games: matches.length,
    wins: matches.filter((match) => match.win).length,
    average:
      kdas.length === 0
        ? null
        : {
            kills: averageOf(kdas.map((kda) => kda.kills)),
            deaths: averageOf(kdas.map((kda) => kda.deaths)),
            assists: averageOf(kdas.map((kda) => kda.assists)),
          },
    topChampion: topChampionsFrom(matches, 1)[0] ?? null,
    mainPosition: mainPositionOf(matches),
  };
}

/**
 * Partidas ranqueadas recentes do jogador na fila da partida, com cache de dez minutos por jogador
 * e fila. Uma chamada lista os ids e uma busca cada partida. Partida que falha fica de fora. Se
 * todas falharem, o erro sobe e não entra no cache.
 */
export function loadRecentStats(
  region: RegionId,
  puuid: string,
  queueId: number,
): Promise<PlayerStats> {
  return cached(
    `live-stats:v1:${region}:${puuid}:${queueId}`,
    LIVE_STATS_CACHE_SECONDS,
    async () => {
      const riot = getRiotClient();
      const matchIds = await riot.getMatchIds({
        region,
        puuid,
        queue: queueId,
        type: "ranked",
        count: LIVE_STATS_MATCH_COUNT,
        priority: "user",
      });

      const settled = await Promise.allSettled(
        matchIds.map((matchId) => riot.getMatch({ region, matchId, priority: "user" })),
      );

      const matches: RecentMatch[] = [];
      let failed = 0;
      for (const result of settled) {
        if (result.status === "rejected") {
          failed += 1;
          continue;
        }
        const match = recentMatchFrom(result.value, puuid);
        if (match !== null) matches.push(match);
      }
      if (failed > 0 && failed === matchIds.length) {
        throw new Error("Nenhuma partida recente pôde ser carregada");
      }

      matches.sort((a, b) => b.playedAtMs - a.playedAtMs);
      return summarizeStats(matches);
    },
  );
}
