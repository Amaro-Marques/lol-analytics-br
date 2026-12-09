import { z } from "zod";
import { getRegion, type RegionId, type RoutingCluster } from "@lol/shared/regions";
import type { APEX_TIERS, Tier } from "@lol/shared/tiers";
import { RiotApiError, RiotNetworkError, RiotResponseError } from "./errors";
import { parseRateLimitHeader } from "./rate-limit";
import { backoffMs } from "./retry";
import { RequestScheduler, type Priority } from "./scheduler";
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

export type { Priority } from "./scheduler";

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
 * Único ponto de acesso à API da Riot. Cada método informa a plataforma (`region`), que define
 * o host e os limites. Endpoints regionais (ACCOUNT-V1, MATCH-V5) usam o cluster da região.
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
  readonly method: string;
  readonly priority: Priority;
}

export function createRiotClient(options: RiotClientOptions): RiotClient {
  const fetchImpl: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const random = options.random ?? Math.random;
  const now = options.now ?? Date.now;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const scheduler = new RequestScheduler(now);
  const baseUrl = options.baseUrl?.replace(/\/+$/, "") || undefined;

  async function call<T>(target: CallTarget, schema: z.ZodType<T>): Promise<T> {
    const path = new URL(target.url).pathname;

    for (let attempt = 0; ; attempt += 1) {
      await scheduler.acquire({
        region: target.region,
        method: target.method,
        priority: target.priority,
      });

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
      observeLimits(target, response);

      if (response.ok) return parseBody(response, schema, path);

      if (response.status === 429) {
        const retryAfterMs = readRetryAfterMs(response.headers);
        blockAfterRateLimit(target, response.headers, now() + retryAfterMs);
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

  function observeLimits(target: CallTarget, response: Response): void {
    const appWindows = parseRateLimitHeader(response.headers.get("X-App-Rate-Limit"));
    if (appWindows !== null) scheduler.observeAppLimit(target.region, appWindows);

    const methodWindows = parseRateLimitHeader(response.headers.get("X-Method-Rate-Limit"));
    if (methodWindows !== null) {
      scheduler.observeMethodLimit(target.region, target.method, methodWindows);
    }
  }

  function blockAfterRateLimit(target: CallTarget, headers: Headers, until: number): void {
    // X-Rate-Limit-Type indica qual limite estourou. Sem o header, bloqueia os dois por segurança.
    const scope = headers.get("X-Rate-Limit-Type");
    if (scope !== "method") scheduler.blockApp(target.region, until);
    if (scope !== "application") scheduler.blockMethod(target.region, target.method, until);
  }

  return {
    getAccountByRiotId({ region, gameName, tagLine, priority }) {
      const { routing } = getRegion(region);
      const path = `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`;
      return call(
        {
          url: regionalUrl(routing, path, baseUrl),
          region,
          method: "account-v1/by-riot-id",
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
          method: "summoner-v4/by-puuid",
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
          method: "league-v4/entries/by-puuid",
          priority,
        },
        leagueEntriesByPuuidSchema,
      );
    },

    getLeagueEntries({ region, queue, tier, division, page, priority }) {
      const path = `/lol/league/v4/entries/${queue}/${tier}/${division}${toQuery({ page })}`;
      return call(
        { url: platformUrl(region, path, baseUrl), region, method: "league-v4/entries", priority },
        z.array(leagueEntrySchema),
      );
    },

    getApexLeague({ region, queue, tier, priority }) {
      const path = `/lol/league/v4/${APEX_PATHS[tier]}/by-queue/${queue}`;
      return call(
        { url: platformUrl(region, path, baseUrl), region, method: "league-v4/apex", priority },
        apexLeagueSchema,
      );
    },

    getMatchIds({ region, puuid, priority, ...filters }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids${toQuery(filters)}`;
      return call(
        { url: regionalUrl(routing, path, baseUrl), region, method: "match-v5/ids", priority },
        matchIdsSchema,
      );
    },

    getMatch({ region, matchId, priority }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/${encodeURIComponent(matchId)}`;
      return call(
        { url: regionalUrl(routing, path, baseUrl), region, method: "match-v5/match", priority },
        matchSchema,
      );
    },

    getMatchTimeline({ region, matchId, priority }) {
      const { routing } = getRegion(region);
      const path = `/lol/match/v5/matches/${encodeURIComponent(matchId)}/timeline`;
      return call(
        { url: regionalUrl(routing, path, baseUrl), region, method: "match-v5/timeline", priority },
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
          method: "account-v1/by-puuid",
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
          method: "spectator-v5/active-games",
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
          method: "champion-mastery-v4/by-puuid",
          priority,
        },
        championMasteriesSchema,
      );
    },
  };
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
