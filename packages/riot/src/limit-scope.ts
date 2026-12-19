import { getRegion, type RegionId, type RoutingCluster } from "@lol/shared/regions";

/**
 * Host que a chamada usa. "p:<plataforma>" (ex.: "p:br1") ou "r:<cluster>" (ex.: "r:americas").
 * ACCOUNT-V1 e MATCH-V5 usam o cluster; br1, la1, la2 e na1 dividem "r:americas".
 * Ver docs/DECISIONS.md (033).
 */
export type LimitScope = `p:${RegionId}` | `r:${RoutingCluster}`;

/** Templates de método, os mesmos usados como chave de limite em `client.ts`. */
export const RIOT_METHOD = {
  accountByRiotId: "account-v1/by-riot-id",
  accountByPuuid: "account-v1/by-puuid",
  matchIds: "match-v5/ids",
  match: "match-v5/match",
  matchTimeline: "match-v5/timeline",
  summonerByPuuid: "summoner-v4/by-puuid",
  leagueEntriesByPuuid: "league-v4/entries/by-puuid",
  leagueEntries: "league-v4/entries",
  leagueApex: "league-v4/apex",
  activeGame: "spectator-v5/active-games",
  championMasteries: "champion-mastery-v4/by-puuid",
} as const;

export type RiotMethod = (typeof RIOT_METHOD)[keyof typeof RIOT_METHOD];

/** Para onde o método vai: host da plataforma ou cluster regional. */
export const METHOD_HOST = {
  [RIOT_METHOD.accountByRiotId]: "routing",
  [RIOT_METHOD.accountByPuuid]: "routing",
  [RIOT_METHOD.matchIds]: "routing",
  [RIOT_METHOD.match]: "routing",
  [RIOT_METHOD.matchTimeline]: "routing",
  [RIOT_METHOD.summonerByPuuid]: "platform",
  [RIOT_METHOD.leagueEntriesByPuuid]: "platform",
  [RIOT_METHOD.leagueEntries]: "platform",
  [RIOT_METHOD.leagueApex]: "platform",
  [RIOT_METHOD.activeGame]: "platform",
  [RIOT_METHOD.championMasteries]: "platform",
} as const satisfies Record<RiotMethod, "platform" | "routing">;

export function isKnownRiotMethod(method: string): method is RiotMethod {
  return Object.hasOwn(METHOD_HOST, method);
}

/** Escopo do bucket a partir da plataforma e do método. Método fora da tabela é erro. */
export function limitScopeFor(region: RegionId, method: string): LimitScope {
  if (!isKnownRiotMethod(method)) {
    throw new Error(`Método da Riot sem escopo de host: ${method}.`);
  }
  if (METHOD_HOST[method] === "platform") return `p:${region}`;
  return `r:${getRegion(region).routing}`;
}
