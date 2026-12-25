import { createRiotClient, type RiotClient, type RiotClientOptions } from "@lol/riot/client";
import { LocalRateLimiter, type RateLimiter } from "@lol/riot/limiter";
import {
  FALLBACK_WINDOW_FACTOR,
  RedisRateLimiter,
  limiterNamespace,
  type LimiterStore,
} from "@lol/riot/redis-limiter";
import { parseServerEnv } from "@lol/shared/env";
import { evalLimiterScript } from "./redis";
import { withDeadlineLimiter } from "./riot-deadline";
import { LIVE_BULK_DEADLINE_MS, SCREEN_DEADLINE_MS } from "./visitor-limits";

let limiter: RateLimiter | undefined;
let client: RiotClient | undefined;
let visitClient: RiotClient | undefined;
let refreshClient: RiotClient | undefined;
let liveClient: RiotClient | undefined;
let liveBulkClient: RiotClient | undefined;

/** Todos os clientes do processo dividem o mesmo limiter: a cota da chave é uma só. */
function buildClient(
  extra: Pick<RiotClientOptions, "maxLimiterWaitMs" | "maxRetries">,
): RiotClient {
  const env = parseServerEnv(process.env);
  limiter ??= createSiteLimiter(env.RIOT_API_KEY);
  // parseServerEnv só aceita RIOT_API_BASE_URL em host local com E2E=1.
  return createRiotClient({
    apiKey: env.RIOT_API_KEY,
    limiter,
    ...(env.RIOT_API_BASE_URL ? { baseUrl: env.RIOT_API_BASE_URL } : {}),
    ...extra,
  });
}

function createSiteLimiter(apiKey: string): RateLimiter {
  const store: LimiterStore = {
    run: (script, keys, args) => evalLimiterScript(script, keys, args),
  };
  return withDeadlineLimiter(
    new RedisRateLimiter({
      store,
      namespace: limiterNamespace(apiKey),
      fallback: new LocalRateLimiter(Date.now, FALLBACK_WINDOW_FACTOR),
      onOutage: () => {
        console.warn("Redis do limite da Riot indisponível; o site usa o limite local conservador");
      },
    }),
  );
}

/** Cliente da Riot do web, criado na primeira chamada para o build não exigir o env. */
export function getRiotClient(): RiotClient {
  client ??= buildClient({});
  return client;
}

/** Cliente da visita ao perfil: prazo na fila do limiter, com as repetições padrão. */
export function getVisitRiotClient(): RiotClient {
  visitClient ??= buildClient({ maxLimiterWaitMs: SCREEN_DEADLINE_MS });
  return visitClient;
}

/** Cliente da atualização de perfil: prazo na fila do limiter e uma repetição só. */
export function getRefreshRiotClient(): RiotClient {
  refreshClient ??= buildClient({ maxLimiterWaitMs: SCREEN_DEADLINE_MS, maxRetries: 1 });
  return refreshClient;
}

/** Conta e partida ativa do ao vivo: prazo total de 8 s, prioridade `user` nas chamadas. */
export function getLiveRiotClient(): RiotClient {
  liveClient ??= buildClient({ maxLimiterWaitMs: SCREEN_DEADLINE_MS });
  return liveClient;
}

/** Elos, maestria, ids e partidas dos 10 jogadores: prazo total de 30 s. */
export function getLiveBulkRiotClient(): RiotClient {
  liveBulkClient ??= buildClient({ maxLimiterWaitMs: LIVE_BULK_DEADLINE_MS });
  return liveBulkClient;
}
