import { describe, expect, it } from "vitest";

import { ENABLED_REGION_IDS, REGIONS, REGION_IDS, getRegion, isRegionId } from "./regions";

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

  it("isRegionId aceita só ids cadastrados", () => {
    expect(isRegionId("kr")).toBe(true);
    expect(isRegionId("toString")).toBe(false);
    expect(isRegionId("xx9")).toBe(false);
  });
});
