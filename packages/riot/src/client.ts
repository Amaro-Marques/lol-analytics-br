import { z } from "zod";
import { getRegion, type RegionId, type RoutingCluster } from "@lol/shared/regions";
import type { APEX_TIERS, Tier } from "@lol/shared/tiers";
import { RiotApiError, RiotBusyError, RiotNetworkError, RiotResponseError } from "./errors";
import { limitScopeFor, RIOT_METHOD, type LimitScope, type RiotMethod } from "./limit-scope";
import type { Priority, RateLimiter } from "./limiter";
import { parseRateLimitHeader } from "./rate-limit";
import { backoffMs } from "./retry";
import { RequestScheduler } from "./scheduler";
import {
  accountSchema,
  apexLeagueSchema,
  championMasteriesSchema,
  currentGameInfoSchema,
  leagueEntriesByPuuidSchema,
  leagueEntrySchema,
  matchIdsSchema,
  matchSchema,
  matchTimelineSchema,
  summonerSchema,
  type AccountDto,
  type ApexLeagueDto,
  type ChampionMasteryDto,
  type CurrentGameInfoDto,
  type DIVISIONS,
  type LeagueEntryDto,
  type MatchDto,
  type MatchTimelineDto,
  type SummonerDto,
} from "./schemas";

export type { Priority, RateLimiter } from "./limiter";

export type ApexTier = (typeof APEX_TIERS)[number];
export type DivisionalTier = Exclude<Tier, ApexTier>;
export type Division = (typeof DIVISIONS)[number];
export type RankedQueue = "RANKED_SOLO_5x5" | "RANKED_FLEX_SR";
export type MatchType = "ranked" | "normal" | "tourney" | "tutorial";

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface RiotClientOptions {
  readonly apiKey: string;
  /** Padrão: `fetch` global. Trocar só em testes. */
  readonly fetch?: FetchLike;
  /** Repetições após a primeira tentativa (429, 5xx e falha de rede). Padrão: 3. */
  readonly maxRetries?: number;
  /** Tempo máximo de cada tentativa, incluindo a leitura do corpo. Padrão: 10 s. */
  readonly timeoutMs?: number;
  readonly random?: () => number;
  readonly now?: () => number;
  /** Limiter injetado. Padrão: um RequestScheduler deste processo. */
  readonly limiter?: RateLimiter;
  /**
   * Prazo para conseguir uma vaga no limiter. Vencido, a chamada rejeita com RiotBusyError.
   * Ausente: espera sem limite.
   */
  readonly maxLimiterWaitMs?: number;
  /** Chamado a cada resposta HTTP recebida, para contar 429, 5xx e latência. */
  readonly onResponse?: (event: ResponseEvent) => void;
  /**
   * Substitui os hosts da Riot (`br1.api.riotgames.com`, `americas.api.riotgames.com`, ...).
   * Ausente, o cliente fala com a API real. Os testes de ponta apontam isto para um servidor falso.
   */
  readonly baseUrl?: string;
}

export interface ResponseEvent {
  readonly status: number;
  readonly path: string;
  readonly durationMs: number;
}

interface CallOptions {
  readonly priority: Priority;
}

/**
 * Único ponto de acesso à API da Riot. Cada método informa a plataforma (`region`). O limite
 * segue o host da chamada: `p:<plataforma>` ou `r:<cluster>` (ACCOUNT-V1 e MATCH-V5).
 */
export interface RiotClient {
  getAccountByRiotId(
    args: CallOptions & { region: RegionId; gameName: string; tagLine: string },
  ): Promise<AccountDto>;
  getSummonerByPuuid(args: CallOptions & { region: RegionId; puuid: string }): Promise<SummonerDto>;
  getLeagueEntriesByPuuid(
    args: CallOptions & { region: RegionId; puuid: string },
  ): Promise<LeagueEntryDto[]>;
  getLeagueEntries(
    args: CallOptions & {
      region: RegionId;
      queue: RankedQueue;
      tier: DivisionalTier;
      division: Division;
      page?: number;
    },
  ): Promise<LeagueEntryDto[]>;
  getApexLeague(
    args: CallOptions & { region: RegionId; queue: RankedQueue; tier: ApexTier },
  ): Promise<ApexLeagueDto>;
  getMatchIds(
    args: CallOptions & {
      region: RegionId;
      puuid: string;
      start?: number;
      count?: number;
      queue?: number;
      type?: MatchType;
      startTime?: number;
      endTime?: number;
    },
  ): Promise<string[]>;
  getMatch(args: CallOptions & { region: RegionId; matchId: string }): Promise<MatchDto>;
  /** MATCH-V5 timeline: os pontos de habilidade de cada participante, em ordem. */
  getMatchTimeline(
    args: CallOptions & { region: RegionId; matchId: string },
  ): Promise<MatchTimelineDto>;
  /** ACCOUNT-V1 por PUUID (roteamento regional). Usado para o Riot ID de cada participante. */
  getAccountByPuuid(args: CallOptions & { region: RegionId; puuid: string }): Promise<AccountDto>;
  /**
   * SPECTATOR-V5 (plataforma). Devolve 404 quando o jogador não está em partida, e o erro chega
   * como RiotApiError com status 404.
   */
  getActiveGameByPuuid(
    args: CallOptions & { region: RegionId; puuid: string },
  ): Promise<CurrentGameInfoDto>;
  /** CHAMPION-MASTERY-V4 por PUUID (plataforma): todos os campeões, com mais pontos primeiro. */
  getChampionMasteries(
    args: CallOptions & { region: RegionId; puuid: string },
  ): Promise<ChampionMasteryDto[]>;
}

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_AFTER_MS = 1_000;
const DEFAULT_TIMEOUT_MS = 10_000;

const APEX_PATHS: Record<ApexTier, string> = {
  MASTER: "masterleagues",
  GRANDMASTER: "grandmasterleagues",
  CHALLENGER: "challengerleagues",
};

interface CallTarget {
  readonly url: string;
  readonly region: RegionId;
  /** Template do endpoint, usado como chave do limite de método. */
  readonly method: RiotMethod;
  readonly priority: Priority;
}

export function createRiotClient(options: RiotClientOptions): RiotClient {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const limiter: RateLimiter = options.limiter ?? new RequestScheduler(now);
  const maxLimiterWaitMs = options.maxLimiterWaitMs;
  const baseUrl = options.baseUrl?.replace(/\/+$/, "") || undefined;

  async function call<T>(target: CallTarget, schema: z.ZodType<T>): Promise<T> {
    const path = new URL(target.url).pathname;
    const scope = limitScopeFor(target.region, target.method);

    for (let attempt = 0; ; attempt += 1) {
      try {
        await limiter.acquire({
          region: target.region,
          method: target.method,
          priority: target.priority,
          ...(maxLimiterWaitMs === undefined ? {} : { maxWaitMs: maxLimiterWaitMs }),
        });
      } catch (error) {
        if (error instanceof RiotBusyError) throw new RiotBusyError(path);
        throw error;
      }

      let response: Response;
      const startedAt = now();
      try {
        response = await fetchImpl(target.url, {
          headers: { "X-Riot-Token": options.apiKey, Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (cause) {
        if (attempt >= maxRetries) throw new RiotNetworkError(path, cause);
        await sleep(backoffMs(attempt, random));
        continue;
      }

      options.onResponse?.({
        status: response.status,
        path,
        durationMs: now() - startedAt,
      });
      await observeLimits(scope, target.method, response);

      if (response.ok) return parseBody(response, schema, path);

      if (response.status === 429) {
        const retryAfterMs = readRetryAfterMs(response.headers);
        await blockAfterRateLimit(scope, target.method, response.headers, now() + retryAfterMs);
        // Sem ler o corpo, a conexão fica presa e o limite aperta mais ainda.
        await discardBody(response);
        if (attempt >= maxRetries) throw new RiotApiError(429, path, retryAfterMs);
        continue;
      }

      if (response.status >= 500 && attempt < maxRetries) {
        await discardBody(response);
        await sleep(backoffMs(attempt, random));
        continue;
      }

      // 4xx de cliente não é repetido: a requisição está errada ou o recurso não existe.
      await discardBody(response);
      throw new RiotApiError(response.status, path);
    }
  }

  async function observeLimits(
    scope: LimitScope,
    method: RiotMethod,
    response: Response,
  ): Promise<void> {
    const appWindows = parseRateLimitHeader(response.headers.get("X-App-Rate-Limit"));
    if (appWindows !== null) {
      await ignoreLimiterError(() => limiter.observeAppLimit(scope, appWindows));
    }

    const methodWindows = parseRateLimitHeader(response.headers.get("X-Method-Rate-Limit"));
    if (methodWindows !== null) {
      await ignoreLimiterError(() => limiter.observeMethodLimit(scope, method, methodWindows));
    }
  }

  async function blockAfterRateLimit(
    scope: LimitScope,
    method: RiotMethod,
    headers: Headers,
    until: number,
  ): Promise<void> {
    // X-Rate-Limit-Type indica qual limite estourou. Sem o header, bloqueia os dois por segurança.
    const kind = headers.get("X-Rate-Limit-Type");
    if (kind !== "method") await ignoreLimiterError(() => limiter.blockApp(scope, until));
    if (kind !== "application") {
      await ignoreLimiterError(() => limiter.blockMethod(scope, method, until));
    }
  }

  return {
    getAccountByRiotId({ region, gameName, tagLine, priority }) {
      const { routing } = getRegion(region);
      const path = `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
      return call(
        {
          url: regionalUrl(routing, path, baseUrl),
          region,
          method: RIOT_METHOD.accountByRiotId,
          priority,
        },
        accountSchema,
      );
    },

    getSummonerByPuuid({ region, puuid, priority }) {
      return call(
        {
          url: platformUrl(
            region,
            `/lol/summoner/v4/summoners/by-puuid/${encodeURIComponent(puuid)}`,
            baseUrl,
          ),
          region,
          method: RIOT_METHOD.summonerByPuuid,
          priority,
        },
        summonerSchema,
      );
    },

    getLeagueEntriesByPuuid({ region, puuid, priority }) {
      return call(
        {
          url: platformUrl(
            region,
            `/lol/league/v4/entries/by-puuid/${encodeURIComponent(puuid)}`,
            baseUrl,
          ),
          region,
          method: RIOT_METHOD.leagueEntriesByPuuid,
          priority,
        },
        leagueEntriesByPuuidSchema,
      );
    },

    getLeagueEntries({ region, queue, tier, division, page, priority }) {
      const path = `/lol/league/v4/entries/${queue}/${tier}/${division}${toQuery({ page })}`;
      return call(
        {
          url: platformUrl(region, path, baseUrl),
          region,
          method: RIOT_METHOD.leagueEntries,
          priority,
        },
        z.array(leagueEntrySchema),
      );
    },

    getApexLeague({ region, queue, tier, priority }) {
      const path = `/lol/league/v4/${APEX_PATHS[tier]}/by-queue/${queue}`;
      return call(
        {
          url: platformUrl(region, path, baseUrl),
          region,
          method: RIOT_METHOD.leagueApex,
          priority,
        },
        apexLeagueSchema,
      );
    },

    getMatchIds({ region, puuid, priority, ...filters }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids${toQuery(filters)}`;
      return call(
        {
          url: regionalUrl(routing, path, baseUrl),
          region,
          method: RIOT_METHOD.matchIds,
          priority,
        },
        matchIdsSchema,
      );
    },

    getMatch({ region, matchId, priority }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
      return call(
        { url: regionalUrl(routing, path, baseUrl), region, method: RIOT_METHOD.match, priority },
        matchSchema,
      );
    },

    getMatchTimeline({ region, matchId, priority }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/${encodeURIComponent(matchId)}/timeline`;
      return call(
        {
          url: regionalUrl(routing, path, baseUrl),
          region,
          method: RIOT_METHOD.matchTimeline,
          priority,
        },
        matchTimelineSchema,
      );
    },

    getAccountByPuuid({ region, puuid, priority }) {
      const { routing } = getRegion(region);
      const path = `/riot/account/v1/accounts/by-puuid/${encodeURIComponent(puuid)}`;
      return call(
        {
          url: regionalUrl(routing, path, baseUrl),
          region,
          method: RIOT_METHOD.accountByPuuid,
          priority,
        },
        accountSchema,
      );
    },

    getActiveGameByPuuid({ region, puuid, priority }) {
      const path = `/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`;
      return call(
        {
          url: platformUrl(region, path, baseUrl),
          region,
          method: RIOT_METHOD.activeGame,
          priority,
        },
        currentGameInfoSchema,
      );
    },

    getChampionMasteries({ region, puuid, priority }) {
      const path = `/lol/champion-mastery/v4/champion-masteries/by-puuid/${encodeURIComponent(puuid)}`;
      return call(
        {
          url: platformUrl(region, path, baseUrl),
          region,
          method: RIOT_METHOD.championMasteries,
          priority,
        },
        championMasteriesSchema,
      );
    },
  };
}

/** Falha do limiter não pode derrubar uma resposta que a Riot já deu. */
async function ignoreLimiterError(operation: () => void | Promise<void>): Promise<void> {
  try {
    await operation();
  } catch {
    // O corpo da resposta segue o caminho normal: sucesso, retry ou erro HTTP.
  }
}

function platformUrl(region: RegionId, path: string, baseUrl?: string): string {
  return `${baseUrl ?? `https://${region}.api.riotgames.com`}${path}`;
}

function regionalUrl(routing: RoutingCluster, path: string, baseUrl?: string): string {
  return `${baseUrl ?? `https://${routing}.api.riotgames.com`}${path}`;
}

function toQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
}

function readRetryAfterMs(headers: Headers): number {
  if (!headers.has("Retry-After")) return DEFAULT_RETRY_AFTER_MS;
  const seconds = Number(headers.get("Retry-After"));
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : DEFAULT_RETRY_AFTER_MS;
}

async function parseBody<T>(response: Response, schema: z.ZodType<T>, path: string): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    // Timeout ou queda de conexão durante a leitura do corpo é falha de rede: volta para a fila.
    if (isTransportError(cause)) throw new RiotNetworkError(path, cause);
    throw new RiotResponseError(path, "o corpo não é JSON válido");
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
      .join("; ");
    throw new RiotResponseError(path, details);
  }
  return parsed.data;
}

/** Erro de transporte: timeout, cancelamento ou falha de conexão. Não é erro de formato. */
function isTransportError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  return (
    error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Solta o corpo que não vamos ler, para a conexão voltar ao pool. */
async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // O corpo já pode ter sido fechado pela própria resposta.
  }
}
