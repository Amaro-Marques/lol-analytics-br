import { createRiotClient, type RiotClient } from "@lol/riot/client";
import { parseServerEnv } from "@lol/shared/env";

let client: RiotClient | undefined;

/**
 * Cliente da Riot usado pelo site. Uma instância por processo, com o rate limit dela. O worker
 * tem o seu, então os dois processos dividem a cota da chave sem coordenação.
 */
export function getRiotClient(): RiotClient {
  if (client !== undefined) return client;

  const env = parseServerEnv(process.env);
  client = createRiotClient(
    env.RIOT_API_BASE_URL
      ? { apiKey: env.RIOT_API_KEY, baseUrl: env.RIOT_API_BASE_URL }
      : { apiKey: env.RIOT_API_KEY },
  );
  return client;
}
