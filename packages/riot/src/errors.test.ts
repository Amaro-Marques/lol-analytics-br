import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { RiotApiError, RiotNetworkError, RiotResponseError, riotRoute } from "./errors";

const NAME = "NomeJogador";
const TAG = "BR1";
const PUUID = "puuid-secreto-xyz";
const ACCOUNT_PATH = `/riot/account/v1/accounts/by-riot-id/${NAME}/${TAG}`;
const SUMMONER_PATH = `/lol/summoner/v4/summoners/by-puuid/${PUUID}`;
const MATCH_IDS_PATH = `/lol/match/v5/matches/by-puuid/${PUUID}/ids`;

function leaksPlayerData(text: string): boolean {
  return text.includes(NAME) || text.includes(TAG) || text.includes(PUUID);
}

describe("riotRoute", () => {
  it("tira nome, tag e puuid e mantém o resto da rota", () => {
    expect(riotRoute(ACCOUNT_PATH)).toBe("/riot/account/v1/accounts/by-riot-id/…");
    expect(riotRoute(SUMMONER_PATH)).toBe("/lol/summoner/v4/summoners/by-puuid/…");
    expect(riotRoute(MATCH_IDS_PATH)).toBe("/lol/match/v5/matches/by-puuid/…/ids");
    expect(riotRoute("profile-missing")).toBe("profile-missing");
  });
});

describe("erros da Riot sem dado do jogador", () => {
  const errors = [
    new RiotApiError(404, ACCOUNT_PATH),
    new RiotApiError(503, SUMMONER_PATH),
    new RiotNetworkError(MATCH_IDS_PATH, new Error("ECONNRESET")),
    new RiotResponseError(SUMMONER_PATH, "campo ausente"),
  ];

  it("a mensagem mostra status e rota, sem nome, tag nem puuid", () => {
    expect(errors[0]?.message).toBe(
      "A Riot respondeu 404 em /riot/account/v1/accounts/by-riot-id/….",
    );
    expect(errors[1]?.message).toContain("503");
    expect(errors[1]?.message).toContain("/lol/summoner/v4/summoners/by-puuid/…");
    for (const error of errors) {
      expect(leaksPlayerData(error.message)).toBe(false);
    }
  });

  it("path continua inteiro no código e não sai em inspect nem em JSON", () => {
    expect(errors[0]?.path).toBe(ACCOUNT_PATH);
    expect(errors[1]?.path).toBe(SUMMONER_PATH);
    expect(errors[0]?.path.startsWith("/riot/account/v1/accounts/by-riot-id/")).toBe(true);

    for (const error of errors) {
      expect(Object.keys(error)).not.toContain("path");
      expect(leaksPlayerData(inspect(error))).toBe(false);
      expect(leaksPlayerData(JSON.stringify(error))).toBe(false);
      expect(JSON.stringify(error)).not.toContain("path");
    }
  });
});
