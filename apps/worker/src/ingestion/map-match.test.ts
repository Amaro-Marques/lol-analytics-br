import { describe, expect, it } from "vitest";
import { mapMatch } from "./map-match";
import { patchFromGameVersion } from "./patch";
import { buildMatch } from "./test-fixtures";

describe("patchFromGameVersion", () => {
  it("usa major e minor da versão do jogo", () => {
    expect(patchFromGameVersion("16.23.841.8428")).toBe("16.23");
  });

  it("recusa versões sem números no major e no minor", () => {
    expect(patchFromGameVersion("")).toBeNull();
    expect(patchFromGameVersion("16")).toBeNull();
    expect(patchFromGameVersion("abc.def")).toBeNull();
  });
});

describe("mapMatch", () => {
  it("converte a partida em linhas com patch, vencedor e itens achatados", () => {
    const result = mapMatch(buildMatch(), "br1");

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.match).toMatchObject({
      matchId: "BR1_3000000001",
      region: "br1",
      patch: "16.23",
      winnerTeamId: 100,
      durationSeconds: 1800,
    });
    expect(result.value.participants[0]).toMatchObject({
      puuid: "p1",
      role: "TOP",
      spells: [4, 14],
      items: [3078, 3047, 0, 0, 0, 0, 3340],
      win: true,
    });
    expect(result.value.puuids).toEqual(["p1", "p2"]);
  });

  it("grava role nulo quando a Riot não informa a posição", () => {
    const result = mapMatch(buildMatch({ teamPosition: "" }), "br1");

    expect(result.ok && result.value.participants[0]?.role).toBeNull();
  });

  it("recusa partidas fora da fila solo/duo", () => {
    const result = mapMatch(buildMatch({ queueId: 440 }), "br1");

    expect(result).toEqual({ ok: false, reason: "fila 440 fora do escopo" });
  });
});
