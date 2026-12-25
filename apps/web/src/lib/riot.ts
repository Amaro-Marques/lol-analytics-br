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

/** Com alguém olhando para o perfil ou para o botão, ninguém espera um bloqueio longo do limiter. */
const SCREEN_LIMITER_WAIT_MS = 8_000;

let limiter: RateLimiter | undefined;
let client: RiotClient | undefined;
let visitClient: RiotClient | undefined;
let refreshClient: RiotClient | undefined;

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
  return new RedisRateLimiter({
    store,
    namespace: limiterNamespace(apiKey),
    fallback: new LocalRateLimiter(Date.now, FALLBACK_WINDOW_FACTOR),
    onOutage: () => {
      console.warn("Redis do limite da Riot indisponível; o site usa o limite local conservador");
    },
  });
}

/** Cliente da Riot do web, criado na primeira chamada para o build não exigir o env. */
export function getRiotClient(): RiotClient {
  client ??= buildClient({});
  return client;
}

/** Cliente da visita ao perfil: prazo na fila do limiter, com as repetições padrão. */
export function getVisitRiotClient(): RiotClient {
  visitClient ??= buildClient({ maxLimiterWaitMs: SCREEN_LIMITER_WAIT_MS });
  return visitClient;
}

/** Cliente da atualização de perfil: prazo na fila do limiter e uma repetição só. */
export function getRefreshRiotClient(): RiotClient {
  refreshClient ??= buildClient({ maxLimiterWaitMs: SCREEN_LIMITER_WAIT_MS, maxRetries: 1 });
  return refreshClient;
}
