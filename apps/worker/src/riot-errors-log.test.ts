import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { RiotApiError, RiotNetworkError, RiotResponseError } from "@lol/riot/errors";
import { createWorkerLogger } from "./log";

const NAME = "NomeJogador";
const TAG = "BR1";
const PUUID = "puuid-secreto-xyz";

function leaksPlayerData(text: string): boolean {
  return text.includes(NAME) || text.includes(TAG) || text.includes(PUUID);
}

describe("log do worker para erros da Riot", () => {
  it("inspect e pino não levam nome, tag nem puuid, e a mensagem ainda diz status e rota", () => {
    const errors = [
      new RiotApiError(404, `/riot/account/v1/accounts/by-riot-id/${NAME}/${TAG}`),
      new RiotNetworkError(`/lol/summoner/v4/summoners/by-puuid/${PUUID}`, new Error("ECONNRESET")),
      new RiotResponseError(`/lol/match/v5/matches/by-puuid/${PUUID}/ids`, "campo ausente"),
    ];

    const lines: string[] = [];
    const logger = createWorkerLogger("worker-test", {
      write: (line: string) => {
        lines.push(line);
      },
    });

    for (const error of errors) {
      expect(leaksPlayerData(inspect(error))).toBe(false);
      logger.warn({ err: error }, "Tentativa de job falhou");
      logger.warn({ err: error.message }, "Tentativa de job falhou");
    }

    const logged = lines.join("");
    expect(leaksPlayerData(logged)).toBe(false);
    expect(errors[0]?.message).toContain("404");
    expect(errors[0]?.message).toContain("/riot/account/v1/accounts/by-riot-id/…");
    expect(logged).toContain("404");
    expect(logged).toContain("/riot/account/v1/accounts/by-riot-id/");
  });
});
