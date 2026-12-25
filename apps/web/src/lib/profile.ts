import { unstable_cache } from "next/cache";
import { cache } from "react";
import type { RiotClient } from "@lol/riot/client";
import { RiotApiError, RiotResponseError } from "@lol/riot/errors";
import type { LeagueEntryDto, MatchDto } from "@lol/riot/schemas";
import type { RegionId } from "@lol/shared/regions";
import {
  isAccountByRiotIdNotFound,
  rejectIfProfileMissing,
  rememberMissingProfile,
} from "./profile-missing";
import { cached, readCache } from "./redis";
import { getVisitRiotClient } from "./riot";
import { withDeadline } from "./riot-deadline";
import { countVisitor } from "./visitor-cap";
import { SCREEN_DEADLINE_MS } from "./visitor-limits";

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
  /** Quando os dados saíram da Riot, em milissegundos desde a época. */
  readonly fetchedAtMs: number;
}

const GAME_NAME_PATTERN = /^.{3,16}$/u;
const TAG_LINE_PATTERN = /^[\p{L}\p{N}]{3,5}$/u;
/** Marcas invisíveis de direção que podem vir junto ao copiar um Riot ID. */
const DIRECTION_MARKS = /[\u2066-\u2069]/gu;
const FORBIDDEN_NAME_CHARS = /[\p{Cc}\p{Cs}\p{Co}\p{Cn}#/\\<>{}|%?&"=;]/u;
const NAME_HAS_LETTER_OR_NUMBER = /[\p{L}\p{N}]/u;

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
  const name = gameName.replace(DIRECTION_MARKS, "").trim();
  const tag = tagLine.replace(DIRECTION_MARKS, "").trim();
  if (!GAME_NAME_PATTERN.test(name) || !TAG_LINE_PATTERN.test(tag)) return null;
  if (FORBIDDEN_NAME_CHARS.test(name) || !NAME_HAS_LETTER_OR_NUMBER.test(name)) return null;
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

/** Partida que a Riot não vai entregar numa nova tentativa: não existe ou veio fora do formato. */
function isPermanentMatchFailure(error: unknown): boolean {
  if (error instanceof RiotResponseError) return true;
  return error instanceof RiotApiError && error.status === 404;
}

interface FetchProfileOptions {
  readonly riot: RiotClient;
  /** Partidas já carregadas. Partida encerrada não muda, então não é buscada de novo. */
  readonly known?: readonly RecentMatch[];
  /**
   * Falha passageira em uma partida derruba a busca inteira, em vez de só ser contada.
   * O limite de consultas (429) derruba sempre, com ou sem isto.
   */
  readonly strict?: boolean;
}

/** Limite da Riot ou fila do limiter vencida (RiotBusyError também é 429). */
function isRateLimited(error: unknown): boolean {
  return error instanceof RiotApiError && error.status === 429;
}

/** Consulta a Riot, sem cache. As regras de cache ficam em `loadProfile` e na atualização. */
export async function fetchProfile(
  region: RegionId,
  gameName: string,
  tagLine: string,
  { riot, known = [], strict = false }: FetchProfileOptions,
): Promise<Profile> {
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

  const knownById = new Map(known.map((match) => [match.matchId, match]));
  const settled = await Promise.allSettled(
    matchIds.map(async (matchId) => {
      const loaded = knownById.get(matchId);
      if (loaded !== undefined) return loaded;
      const match = await riot.getMatch({ region, matchId, priority: "user" });
      return recentMatchFrom(match, account.puuid);
    }),
  );

  // Uma partida que falha não derruba o perfil: ela é contada e a página avisa. Menos no 429:
  // o limite passa logo, e o perfil incompleto ficaria dez minutos no cache.
  const recent: RecentMatch[] = [];
  let unavailableMatches = 0;
  for (const result of settled) {
    if (result.status === "rejected") {
      const reason: unknown = result.reason;
      if (isRateLimited(reason) || (strict && !isPermanentMatchFailure(reason))) throw reason;
      unavailableMatches += 1;
    } else if (result.value === null) {
      unavailableMatches += 1;
    } else {
      recent.push(result.value);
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
    fetchedAtMs: Date.now(),
  };
}

async function visitProfile(region: RegionId, gameName: string, tagLine: string): Promise<Profile> {
  try {
    return await withDeadline(SCREEN_DEADLINE_MS, () =>
      fetchProfile(region, gameName, tagLine, { riot: getVisitRiotClient() }),
    );
  } catch (error) {
    if (isAccountByRiotIdNotFound(error)) await rememberMissingProfile(region, gameName, tagLine);
    throw error;
  }
}

/**
 * Cache do Next, só para quando o Redis está fora. Ele devolve o valor vencido enquanto revalida,
 * o que mostraria dados mais velhos que os de uma atualização já feita.
 */
const fetchProfileWithoutRedis = unstable_cache(visitProfile, ["profile", "v4"], {
  revalidate: PROFILE_CACHE_SECONDS,
});

/** Chave do perfil no Redis. Ignora maiúsculas, como a Riot. */
export function profileCacheKey(region: RegionId, gameName: string, tagLine: string): string {
  const id = normalizeRiotId(gameName, tagLine);
  return `profile:v4:${region}:${id.gameName}#${id.tagLine}`;
}

/**
 * Perfil com cache de dez minutos por região e Riot ID, no Redis, para a atualização pedida pelo
 * visitante poder trocá-lo. Erros não entram no cache, então a próxima visita tenta de novo.
 */
export const loadProfile = cache(
  async (region: RegionId, gameName: string, tagLine: string): Promise<Profile> => {
    const id = normalizeRiotId(gameName, tagLine);
    const key = profileCacheKey(region, gameName, tagLine);
    const hit = await readCache<Profile>(key);
    if (hit !== undefined) return hit;
    await rejectIfProfileMissing(region, id.gameName, id.tagLine);
    // Fora do `load` de `cached()`: a mesma promessa é dividida entre visitantes.
    await countVisitor("profile");
    return cached(
      key,
      PROFILE_CACHE_SECONDS,
      () => visitProfile(region, id.gameName, id.tagLine),
      () => fetchProfileWithoutRedis(region, id.gameName, id.tagLine),
    );
  },
);
