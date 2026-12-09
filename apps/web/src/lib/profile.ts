import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { LeagueEntryDto, MatchDto } from "@lol/riot/schemas";
import type { RegionId } from "@lol/shared/regions";
import { getRiotClient } from "./riot";

/** Fila ranqueada solo/duo: id numérico (queueId) e tipo usado pela LEAGUE-V4. */
export const RANKED_SOLO_QUEUE_ID = 420;
export const RANKED_SOLO_QUEUE_TYPE = "RANKED_SOLO_5x5";
/** Ranqueada flex (queueId 440) e o tipo dela na LEAGUE-V4. */
export const RANKED_FLEX_QUEUE_ID = 440;
export const RANKED_FLEX_QUEUE_TYPE = "RANKED_FLEX_SR";

/** Partidas ranqueadas solo/duo usadas no histórico e nos campeões mais jogados. */
export const RECENT_MATCH_COUNT = 20;

/** Partida mais curta que isso é remake: não vale PDL e fica fora de placares e médias. */
export const REMAKE_MAX_SECONDS = 5 * 60;

export function isRemake(match: { readonly durationSeconds: number }): boolean {
  return match.durationSeconds < REMAKE_MAX_SECONDS;
}

/**
 * Perfil em cache por dez minutos e por Riot ID. Uma busca nova custa cerca de 24 chamadas à Riot
 * (conta, nível, liga, ids e uma por partida), então o cache evita repetir isso a cada visita.
 */
export const PROFILE_CACHE_SECONDS = 10 * 60;

export interface RiotIdParts {
  readonly gameName: string;
  readonly tagLine: string;
}

export interface RankedSummary {
  readonly tier: string;
  /** Divisão (I a IV). Elos apex (Master, Grandmaster e Challenger) não têm divisão. */
  readonly division: string | null;
  readonly leaguePoints: number;
  readonly wins: number;
  readonly losses: number;
  /** A Riot marca três ou mais vitórias seguidas na fila. */
  readonly hotStreak: boolean;
  /** Cem ou mais partidas no mesmo elo. */
  readonly veteran: boolean;
  /** Acabou de subir para este elo. */
  readonly freshBlood: boolean;
}

export interface RecentMatch {
  readonly matchId: string;
  readonly championId: number;
  readonly championName: string | null;
  readonly win: boolean;
  readonly kills: number | null;
  readonly deaths: number | null;
  readonly assists: number | null;
  /** Posição jogada (TOP, JUNGLE, MIDDLE, BOTTOM ou UTILITY), quando a Riot informa. */
  readonly position: string | null;
  readonly durationSeconds: number;
  /** Início da partida em milissegundos desde a época. Número, para o cache guardar em JSON. */
  readonly playedAtMs: number;
  readonly patch: string;
}

export interface ChampionUsage {
  readonly championId: number;
  readonly championName: string | null;
  readonly games: number;
  readonly wins: number;
}

export interface Profile {
  readonly region: RegionId;
  readonly riotId: RiotIdParts;
  readonly level: number;
  readonly profileIconId: number;
  readonly ranked: RankedSummary | null;
  readonly flex: RankedSummary | null;
  /** Mais recentes primeiro. */
  readonly recent: readonly RecentMatch[];
  readonly topChampions: readonly ChampionUsage[];
  /** Partidas listadas pela Riot que não puderam ser carregadas. */
  readonly unavailableMatches: number;
}

const GAME_NAME_PATTERN = /^.{3,16}$/u;
const TAG_LINE_PATTERN = /^[\p{L}\p{N}]{3,5}$/u;

/**
 * Segmento de URL de um Riot ID ("A%20Pequena%20Raposa" vira "A Pequena Raposa"). Aplicar duas
 * vezes é seguro, porque Riot ID não tem "%". Se a codificação estiver inválida, devolve o texto.
 */
export function decodeRiotIdSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Forma da chave de cache. A ACCOUNT-V1 ignora maiúsculas, então "Foo#BR1" e "foo#br1" são a
 * mesma conta e não devem gastar duas consultas. O nome exibido continua o que a Riot devolve.
 */
export function normalizeRiotId(gameName: string, tagLine: string): RiotIdParts {
  return { gameName: gameName.toLowerCase(), tagLine: tagLine.toLowerCase() };
}

/** Valida nome e tag (3 a 16 caracteres para o nome, 3 a 5 letras ou números para a tag). */
export function parseRiotId(gameName: string, tagLine: string): RiotIdParts | null {
  const name = gameName.trim();
  const tag = tagLine.trim();
  if (!GAME_NAME_PATTERN.test(name) || !TAG_LINE_PATTERN.test(tag)) return null;
  return { gameName: name, tagLine: tag };
}

/** Separa "Nome#TAG", como o usuário digita. Devolve null se não houver exatamente um "#". */
export function parseRiotIdInput(input: string): RiotIdParts | null {
  const hash = input.indexOf("#");
  if (hash < 0 || input.indexOf("#", hash + 1) >= 0) return null;
  return parseRiotId(input.slice(0, hash), input.slice(hash + 1));
}

/** Elos apex não têm divisão. A Riot manda "I" para eles, então o valor é descartado. */
const APEX_TIERS = new Set(["MASTER", "GRANDMASTER", "CHALLENGER"]);

/** Elo ranqueado solo/duo. */
export function rankedSoloFrom(entries: readonly LeagueEntryDto[]): RankedSummary | null {
  return rankedFrom(entries, RANKED_SOLO_QUEUE_TYPE);
}

/** Elo ranqueado de uma fila, pelo tipo da LEAGUE-V4 (solo/duo ou flex). */
export function rankedFrom(
  entries: readonly LeagueEntryDto[],
  queueType: string,
): RankedSummary | null {
  const entry = entries.find((item) => item.queueType === queueType);
  if (entry === undefined) return null;
  return {
    tier: entry.tier,
    division: APEX_TIERS.has(entry.tier) ? null : (entry.rank ?? null),
    leaguePoints: entry.leaguePoints,
    wins: entry.wins,
    losses: entry.losses,
    hotStreak: entry.hotStreak ?? false,
    veteran: entry.veteran ?? false,
    freshBlood: entry.freshBlood ?? false,
  };
}

/** Versão do jogo "16.23.1.4321" vira o patch "16.23", como na ingestão. */
function patchOf(gameVersion: string): string {
  return gameVersion.split(".").slice(0, 2).join(".");
}

/** Resume a partida do jogador, ou devolve null se ele não estiver nela. */
export function recentMatchFrom(match: MatchDto, puuid: string): RecentMatch | null {
  const participant = match.info.participants.find((item) => item.puuid === puuid);
  if (participant === undefined) return null;

  return {
    matchId: match.metadata.matchId,
    championId: participant.championId,
    championName: participant.championName ?? null,
    win: participant.win,
    kills: participant.kills ?? null,
    deaths: participant.deaths ?? null,
    assists: participant.assists ?? null,
    position: participant.teamPosition ? participant.teamPosition : null,
    durationSeconds: match.info.gameDuration,
    playedAtMs: match.info.gameCreation,
    patch: patchOf(match.info.gameVersion),
  };
}

/** Campeões mais jogados nas partidas dadas: por jogos, depois por vitórias, depois por id. */
export function topChampionsFrom(matches: readonly RecentMatch[], limit = 5): ChampionUsage[] {
  const byChampion = new Map<
    number,
    { championName: string | null; games: number; wins: number }
  >();

  for (const match of matches) {
    const current = byChampion.get(match.championId) ?? {
      championName: match.championName,
      games: 0,
      wins: 0,
    };
    current.games += 1;
    if (match.win) current.wins += 1;
    byChampion.set(match.championId, current);
  }

  return [...byChampion.entries()]
    .map(([championId, usage]) => ({ championId, ...usage }))
    .sort((a, b) => b.games - a.games || b.wins - a.wins || a.championId - b.championId)
    .slice(0, limit);
}

/** Taxa de vitória como fração; zero quando não há jogos. */
export function winRate(wins: number, games: number): number {
  return games === 0 ? 0 : wins / games;
}

/** "K/M/A", ou um traço quando algum valor não veio da Riot. */
export function kdaLabel(
  kills: number | null,
  deaths: number | null,
  assists: number | null,
): string {
  if (kills === null || deaths === null || assists === null) return "—";
  return `${kills}/${deaths}/${assists}`;
}

async function fetchProfile(region: RegionId, gameName: string, tagLine: string): Promise<Profile> {
  const riot = getRiotClient();
  const account = await riot.getAccountByRiotId({ region, gameName, tagLine, priority: "user" });

  const [summoner, entries, matchIds] = await Promise.all([
    riot.getSummonerByPuuid({ region, puuid: account.puuid, priority: "user" }),
    riot.getLeagueEntriesByPuuid({ region, puuid: account.puuid, priority: "user" }),
    riot.getMatchIds({
      region,
      puuid: account.puuid,
      queue: RANKED_SOLO_QUEUE_ID,
      type: "ranked",
      count: RECENT_MATCH_COUNT,
      priority: "user",
    }),
  ]);

  // Uma partida que falha não derruba o perfil: ela é contada e a página avisa.
  const settled = await Promise.allSettled(
    matchIds.map((matchId) => riot.getMatch({ region, matchId, priority: "user" })),
  );

  const recent: RecentMatch[] = [];
  let unavailableMatches = 0;
  for (const result of settled) {
    if (result.status === "rejected") {
      unavailableMatches += 1;
      continue;
    }
    const match = recentMatchFrom(result.value, account.puuid);
    if (match === null) {
      unavailableMatches += 1;
    } else {
      recent.push(match);
    }
  }
  recent.sort((a, b) => b.playedAtMs - a.playedAtMs);

  return {
    region,
    riotId: { gameName: account.gameName, tagLine: account.tagLine },
    level: summoner.summonerLevel,
    profileIconId: summoner.profileIconId,
    ranked: rankedSoloFrom(entries),
    flex: rankedFrom(entries, RANKED_FLEX_QUEUE_TYPE),
    recent,
    topChampions: topChampionsFrom(recent.filter((match) => !isRemake(match))),
    unavailableMatches,
  };
}

const fetchProfileCached = unstable_cache(fetchProfile, ["profile", "v3"], {
  revalidate: PROFILE_CACHE_SECONDS,
});

/**
 * Busca o perfil na Riot, com cache de dez minutos por região e Riot ID. A chave ignora maiúsculas.
 * Erros não entram no cache, então a próxima visita tenta de novo. A versão da chave mudou quando
 * o perfil passou a ter flex e ícone, e de novo quando a chave ficou em minúsculas.
 */
export const loadProfile = cache(
  (region: RegionId, gameName: string, tagLine: string): Promise<Profile> => {
    const id = normalizeRiotId(gameName, tagLine);
    return fetchProfileCached(region, id.gameName, id.tagLine);
  },
);
