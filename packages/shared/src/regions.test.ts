import { describe, expect, it } from "vitest";

import {
  ENABLED_REGION_IDS,
  REGIONS,
  REGION_IDS,
  getRegion,
  isRegionId,
  regionIn,
  regionOf,
} from "./regions";

describe("registro de regiões", () => {
  it("cada chave do registro bate com o id da própria região", () => {
    for (const [key, region] of Object.entries(REGIONS)) {
      expect(region.id).toBe(key);
    }
  });

  it("tem ids únicos e em minúsculas, como a Riot usa nos hosts", () => {
    expect(new Set(REGION_IDS).size).toBe(REGION_IDS.length);
    for (const id of REGION_IDS) {
      expect(id).toBe(id.toLowerCase());
    }
  });

  it("usa apenas os clusters de roteamento válidos", () => {
    const clusters = new Set(["americas", "asia", "europe", "sea"]);
    for (const region of Object.values(REGIONS)) {
      expect(clusters.has(region.routing)).toBe(true);
    }
  });

  it("inclui br1 como região inicial, roteada em americas", () => {
    expect(getRegion("br1")).toMatchObject({ routing: "americas", enabled: true });
    expect(ENABLED_REGION_IDS).toContain("br1");
  });

  it("desliga o cluster sea até o roteamento ser confirmado e mantém as outras regiões", () => {
    const sea = REGION_IDS.filter((id) => REGIONS[id].routing === "sea");
    expect(sea).toEqual(["oc1", "ph2", "sg2", "th2", "tw2", "vn2"]);
    for (const id of sea) {
      expect(REGIONS[id].enabled).toBe(false);
      expect(ENABLED_REGION_IDS).not.toContain(id);
    }
    for (const id of REGION_IDS) {
      if (REGIONS[id].routing !== "sea") expect(REGIONS[id].enabled).toBe(true);
    }
  });

  it("monta a preposição com o artigo de cada nome", () => {
    expect([regionIn("br1"), regionOf("br1")]).toEqual(["no Brasil", "do Brasil"]);
    expect([regionIn("kr"), regionOf("kr")]).toEqual(["na Coreia do Sul", "da Coreia do Sul"]);
    expect([regionIn("ph2"), regionOf("ph2")]).toEqual(["nas Filipinas", "das Filipinas"]);
    expect([regionIn("tw2"), regionOf("tw2")]).toEqual(["em Taiwan", "de Taiwan"]);
  });

  it("isRegionId aceita só ids cadastrados", () => {
    expect(isRegionId("kr")).toBe(true);
    expect(isRegionId("toString")).toBe(false);
    expect(isRegionId("xx9")).toBe(false);
  });
});
