import { describe, expect, it } from "vitest";
import { RiotApiError } from "@lol/riot/errors";
import {
  isAccountByRiotIdNotFound,
  isAccountNotFound,
  isSummonerNotFound,
  missingAccountError,
} from "./profile-missing";

describe("isAccountNotFound", () => {
  it("aceita o 404 da ACCOUNT-V1 por Riot ID e o 404 lido do cache", () => {
    const riot = new RiotApiError(404, "/riot/account/v1/accounts/by-riot-id/Ninguem/BR1");
    expect(isAccountByRiotIdNotFound(riot)).toBe(true);
    expect(isAccountNotFound(riot)).toBe(true);
    expect(isAccountNotFound(missingAccountError())).toBe(true);
    expect(isAccountByRiotIdNotFound(missingAccountError())).toBe(false);
  });

  it("separa a conta sem LoL na região da conta que não existe", () => {
    const summoner = new RiotApiError(404, "/lol/summoner/v4/summoners/by-puuid/me");
    const account = new RiotApiError(404, "/riot/account/v1/accounts/by-riot-id/Ninguem/BR1");
    expect(isSummonerNotFound(summoner)).toBe(true);
    expect(isSummonerNotFound(account)).toBe(false);
    expect(isSummonerNotFound(missingAccountError())).toBe(false);
    expect(isSummonerNotFound(new RiotApiError(503, summoner.path))).toBe(false);
  });

  it("recusa 404 de outro endpoint", () => {
    const summoner = new RiotApiError(404, "/lol/summoner/v4/summoners/by-puuid/me");
    expect(isAccountNotFound(summoner)).toBe(false);
    expect(isAccountByRiotIdNotFound(summoner)).toBe(false);
  });
});
