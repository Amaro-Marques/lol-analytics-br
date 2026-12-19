import { readFileSync } from "node:fs";
import { REGION_IDS, getRegion, type RegionId } from "@lol/shared/regions";
import { describe, expect, it } from "vitest";
import { METHOD_HOST, RIOT_METHOD, limitScopeFor, type RiotMethod } from "./limit-scope";

const AMERICAS = ["br1", "la1", "la2", "na1"] as const satisfies readonly RegionId[];

describe("limitScopeFor", () => {
  it("faz br1 e la1 dividirem r:americas no MATCH-V5 e no ACCOUNT-V1", () => {
    const regional: RiotMethod[] = [
      RIOT_METHOD.match,
      RIOT_METHOD.matchIds,
      RIOT_METHOD.matchTimeline,
      RIOT_METHOD.accountByPuuid,
      RIOT_METHOD.accountByRiotId,
    ];

    for (const method of regional) {
      const scopes = AMERICAS.map((region) => limitScopeFor(region, method));
      expect(scopes).toEqual(["r:americas", "r:americas", "r:americas", "r:americas"]);
    }
  });

  it("separa SUMMONER-V4, LEAGUE-V4, SPECTATOR-V5 e maestria por plataforma", () => {
    const platform = Object.entries(METHOD_HOST).flatMap(([method, host]) =>
      host === "platform" ? [method] : [],
    );

    expect(platform).toEqual([
      RIOT_METHOD.summonerByPuuid,
      RIOT_METHOD.leagueEntriesByPuuid,
      RIOT_METHOD.leagueEntries,
      RIOT_METHOD.leagueApex,
      RIOT_METHOD.activeGame,
      RIOT_METHOD.championMasteries,
    ]);

    for (const method of platform) {
      expect(limitScopeFor("br1", method)).toBe("p:br1");
      expect(limitScopeFor("la1", method)).toBe("p:la1");
    }
  });

  it("segue o cluster de cada plataforma em todo o registro", () => {
    for (const region of REGION_IDS) {
      expect(limitScopeFor(region, RIOT_METHOD.summonerByPuuid)).toBe(`p:${region}`);
      expect(limitScopeFor(region, RIOT_METHOD.match)).toBe(`r:${getRegion(region).routing}`);
    }
  });

  it("recusa método que não está na tabela", () => {
    expect(() => limitScopeFor("br1", "m")).toThrow(/sem escopo de host/);
  });

  it("cobre exatamente os métodos que o cliente envia", () => {
    const source = readFileSync(new URL("./client.ts", import.meta.url), "utf8");
    const raw = [...source.matchAll(/method:\s*"([^"]+)"/g)].map((match) => match[1]);
    expect(raw).toEqual([]);

    const declared = Object.values(RIOT_METHOD).toSorted();
    expect(Object.keys(METHOD_HOST).toSorted()).toEqual(declared);
    for (const method of declared) {
      expect(source).toContain(`RIOT_METHOD.${methodKey(method)}`);
    }
  });
});

function methodKey(method: RiotMethod): string {
  const entry = Object.entries(RIOT_METHOD).find(([, value]) => value === method);
  if (entry === undefined) throw new Error(method);
  return entry[0];
}
