import { describe, expect, it } from "vitest";
import type { ChampionInfo } from "./ddragon";
import {
  championHref,
  championSlug,
  laneSlug,
  resolveChampion,
  roleFromLane,
  tierListHref,
} from "./meta-routes";

function champion(ddragonId: string, name: string): ChampionInfo {
  return { ddragonId, name, title: "", icon: "", splash: "", tags: [], attack: 0, magic: 0 };
}

const CHAMPIONS = new Map<number, ChampionInfo>([
  [145, champion("Kaisa", "Kai'Sa")],
  [267, champion("Nami", "Nami")],
  [62, champion("MonkeyKing", "Wukong")],
  [432, champion("Bard", "Bardo")],
  [20, champion("Nunu", "Nunu e Willump")],
  [800, champion("Mel", "Mel")],
]);

describe("rotas", () => {
  it("usa a forma curta de cada posição", () => {
    expect(["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"].map(laneSlug)).toEqual([
      "top",
      "jg",
      "mid",
      "bot",
      "sup",
    ]);
  });

  it("aceita a forma curta, o nome da Riot e o português, sem diferenciar maiúsculas", () => {
    expect(roleFromLane("sup")).toBe("UTILITY");
    expect(roleFromLane("support")).toBe("UTILITY");
    expect(roleFromLane("UTILITY")).toBe("UTILITY");
    expect(roleFromLane("bottom")).toBe("BOTTOM");
    expect(roleFromLane("selva")).toBe("JUNGLE");
    expect(roleFromLane("lane")).toBeUndefined();
    expect(roleFromLane(undefined)).toBeUndefined();
  });
});

describe("resolveChampion", () => {
  it("acha pelo endereço, pelo nome e pelo id numérico", () => {
    expect(resolveChampion("kaisa", CHAMPIONS)).toEqual({ id: 145, slug: "kaisa" });
    expect(resolveChampion("Kai'Sa", CHAMPIONS)).toEqual({ id: 145, slug: "kaisa" });
    expect(resolveChampion("kai-sa", CHAMPIONS)).toEqual({ id: 145, slug: "kaisa" });
    expect(resolveChampion("800", CHAMPIONS)).toEqual({ id: 800, slug: "mel" });
  });

  it("aceita o nome em português e o id do Data Dragon quando eles diferem", () => {
    expect(resolveChampion("bardo", CHAMPIONS)?.slug).toBe("bard");
    expect(resolveChampion("nunu", CHAMPIONS)?.slug).toBe("nunu");
    expect(resolveChampion("monkeyking", CHAMPIONS)).toEqual({ id: 62, slug: "wukong" });
    expect(resolveChampion("wukong", CHAMPIONS)?.id).toBe(62);
  });

  it("recusa campeão desconhecido, e sem Data Dragon aceita só o id numérico", () => {
    expect(resolveChampion("teemo", CHAMPIONS)).toBeNull();
    expect(resolveChampion("999", CHAMPIONS)).toBeNull();
    expect(resolveChampion("nami", new Map())).toBeNull();
    expect(resolveChampion("267", new Map())).toEqual({ id: 267, slug: "267" });
  });
});

describe("links", () => {
  it("monta o endereço do campeão com a rota e a build", () => {
    const query = new URLSearchParams({ build: "8010-3078-6333" });

    expect(championHref(267, CHAMPIONS.get(267), "UTILITY")).toBe("/meta/nami/sup");
    expect(championHref(62, CHAMPIONS.get(62))).toBe("/meta/wukong");
    expect(championHref(145, CHAMPIONS.get(145), "BOTTOM", query)).toBe(
      "/meta/kaisa/bot?build=8010-3078-6333",
    );
    expect(championHref(145, undefined, "BOTTOM")).toBe("/meta/145/bot");
    expect(championSlug(champion("MissFortune", "Miss Fortune"))).toBe("missfortune");
  });

  it("monta o link da tier list pela rota curta e preserva a busca", () => {
    expect(tierListHref("JUNGLE")).toBe("/meta?lane=jg");
    expect(tierListHref("UTILITY", new URLSearchParams("q=nami&sort=jogos"))).toBe(
      "/meta?lane=sup&q=nami&sort=jogos",
    );
    expect(tierListHref("MIDDLE", new URLSearchParams("lane=top&q=ahri"))).toBe(
      "/meta?lane=mid&q=ahri",
    );
    expect(tierListHref("TOP", new URLSearchParams())).toBe("/meta?lane=top");
  });
});
