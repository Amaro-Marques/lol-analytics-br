import { describe, expect, it } from "vitest";
import { itemGroupsFrom, loadItemGroups, versionForPatch } from "./ddragon";

const rift = { "11": true };

/** Trecho do item.json do Data Dragon (16.23), com os campos que a classificação lê. */
const ITEM_FILE = {
  data: {
    // Completos.
    "3078": { gold: { total: 3333, purchasable: true }, tags: ["Damage"], maps: rift },
    "3004": { gold: { total: 2900, purchasable: true }, tags: ["Mana"], maps: rift },
    "3042": { gold: { total: 2900, purchasable: false }, tags: ["Mana"], maps: rift },
    // Bota básica, bota de nível 2 e bota de nível 3 sem a tag Boots.
    "1001": {
      into: ["3006"],
      gold: { total: 300, purchasable: true },
      tags: ["Boots"],
      maps: rift,
    },
    "3006": {
      into: ["3172"],
      gold: { total: 1100, purchasable: true },
      tags: ["AttackSpeed", "Boots"],
      maps: rift,
    },
    "3172": {
      from: ["3006"],
      gold: { total: 1100, purchasable: true },
      tags: ["AttackSpeed"],
      maps: rift,
    },
    // Fora: inicial, épico que vira outro item, consumível, amuleto, item de campeão, item de
    // outro modo e item fora do formato.
    "1055": { gold: { total: 450, purchasable: true }, tags: ["Lane"], maps: rift },
    "3133": { into: ["3071"], gold: { total: 1100, purchasable: true }, maps: rift },
    "3071": { gold: { total: 3000, purchasable: true }, maps: rift },
    "2055": { gold: { total: 75, purchasable: true }, tags: ["Consumable"], maps: rift },
    "3340": { gold: { total: 0, purchasable: true }, tags: ["Trinket"], maps: rift },
    "3600": {
      gold: { total: 3000, purchasable: true },
      requiredChampion: "Kalista",
      maps: rift,
    },
    "223078": { gold: { total: 2500, purchasable: true }, maps: { "11": false } },
    "9999": { gold: "grátis" },
  },
};

describe("itemGroupsFrom", () => {
  it("separa itens completos e botas do Summoner's Rift", () => {
    expect(itemGroupsFrom(ITEM_FILE)).toEqual({
      completed: [3004, 3042, 3071, 3078],
      boots: [3006, 3172],
    });
  });

  it("recusa um arquivo sem o campo data", () => {
    expect(() => itemGroupsFrom({ items: [] })).toThrow();
  });
});

describe("versionForPatch", () => {
  it("escolhe a versão do patch", () => {
    expect(versionForPatch(["16.24.1", "16.23.1", "16.22.1"], "16.23")).toBe("16.23.1");
  });

  it("não confunde 16.2 com 16.23", () => {
    expect(versionForPatch(["16.23.1", "16.2.1"], "16.2")).toBe("16.2.1");
  });

  it("cai na versão mais recente quando o patch não existe", () => {
    expect(versionForPatch(["16.24.1", "16.23.1"], "16.99")).toBe("16.24.1");
  });
});

describe("loadItemGroups", () => {
  it("busca as versões e o item.json da versão do patch", async () => {
    const urls: string[] = [];
    const fetchImpl = async (url: string) => {
      urls.push(url);
      const body = url.endsWith("versions.json") ? ["16.24.1", "16.23.1"] : ITEM_FILE;
      return { ok: true, status: 200, json: async () => body };
    };

    const groups = await loadItemGroups("16.23", fetchImpl);

    expect(urls[1]).toBe("https://ddragon.leagueoflegends.com/cdn/16.23.1/data/en_US/item.json");
    expect(groups.boots).toEqual([3006, 3172]);
  });

  it("lança erro quando o Data Dragon não responde", async () => {
    const fetchImpl = async () => ({ ok: false, status: 503, json: async () => null });

    await expect(loadItemGroups("16.23", fetchImpl)).rejects.toThrow("503");
  });
});
