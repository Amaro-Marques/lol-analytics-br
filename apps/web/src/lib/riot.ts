import { createRiotClient, type RiotClient, type RiotClientOptions } from "@lol/riot/client";
import { LocalRateLimiter, type RateLimiter } from "@lol/riot/limiter";
import { parseServerEnv } from "@lol/shared/env";

/** Na atualização pedida pelo visitante, ninguém espera um bloqueio longo com o botão girando. */
const REFRESH_LIMITER_WAIT_MS = 8_000;

let limiter: RateLimiter | undefined;
let client: RiotClient | undefined;
let refreshClient: RiotClient | undefined;

/** Todos os clientes do processo dividem o mesmo limiter: a cota da chave é uma só. */
function buildClient(
  extra: Pick<RiotClientOptions, "maxLimiterWaitMs" | "maxRetries">,
): RiotClient {
  const env = parseServerEnv(process.env);
  limiter ??= new LocalRateLimiter();
  // RIOT_API_BASE_URL já é recusado em produção por parseServerEnv.
  return createRiotClient({
    apiKey: env.RIOT_API_KEY,
    limiter,
    ...(env.RIOT_API_BASE_URL ? { baseUrl: env.RIOT_API_BASE_URL } : {}),
    ...extra,
  });
}

/** Cliente da Riot do web, criado na primeira chamada para o build não exigir o env. */
export function getRiotClient(): RiotClient {
  client ??= buildClient({});
  return client;
}

/** Cliente da atualização de perfil: prazo na fila do limiter e uma repetição só. */
export function getRefreshRiotClient(): RiotClient {
  refreshClient ??= buildClient({ maxLimiterWaitMs: REFRESH_LIMITER_WAIT_MS, maxRetries: 1 });
  return refreshClient;
}
