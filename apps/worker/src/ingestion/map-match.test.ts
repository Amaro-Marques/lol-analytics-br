import { describe, expect, it } from "vitest";
import { MAX_SKILL_POINTS, mapMatch, skillOrdersFrom } from "./map-match";
import { patchFromGameVersion } from "./patch";
import { buildMatch, buildTimeline } from "./test-fixtures";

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

describe("skillOrdersFrom", () => {
  it("monta a ordem em letras por participante e ignora evoluções", () => {
    const orders = skillOrdersFrom(
      buildTimeline([
        [1, 1],
        [1, 3],
        [2, 2],
        [1, 1, "EVOLVE"],
        [1, 4],
      ]),
    );

    expect(orders).toEqual(
      new Map([
        ["p1", "QER"],
        ["p2", "W"],
      ]),
    );
  });

  it("para no nível 18 e deixa vazio quem não gastou pontos", () => {
    const levelUps = Array.from({ length: 20 }, () => [1, 1] as const);
    const orders = skillOrdersFrom(buildTimeline(levelUps));

    expect(orders.get("p1")).toHaveLength(MAX_SKILL_POINTS);
    expect(orders.get("p2")).toBe("");
  });

  it("ignora participante fora da lista da timeline", () => {
    expect(skillOrdersFrom(buildTimeline([[7, 1]])).get("p1")).toBe("");
  });
});
