import { createRiotClient, type RiotClient } from "@lol/riot/client";

let client: RiotClient | undefined;

/**
 * Cliente da Riot usado pelo site. Uma instância por processo, com o rate limit dela. O worker
 * tem o seu, então os dois processos dividem a cota da chave sem coordenação.
 */
export function getRiotClient(): RiotClient {
  if (client !== undefined) return client;

  const apiKey = process.env.RIOT_API_KEY;
  if (!apiKey) {
    throw new Error("RIOT_API_KEY não está definida. Veja o .env na raiz do monorepo.");
  }

  const baseUrl = process.env.RIOT_API_BASE_URL?.trim();
  client = createRiotClient(baseUrl ? { apiKey, baseUrl } : { apiKey });
  return client;
}
