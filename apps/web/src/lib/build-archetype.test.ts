import { describe, expect, it } from "vitest";
import { buildArchetype } from "./build-archetype";
import { itemTraitsFrom } from "./ddragon";

// Atributos e tags como vêm do item.json do patch 16.23.
const TRINITY = itemTraitsFrom(
  { FlatHPPoolMod: 300, FlatPhysicalDamageMod: 36, PercentAttackSpeedMod: 0.3 },
  ["Health", "Damage", "AttackSpeed"],
);
const KRAKEN = itemTraitsFrom({ FlatPhysicalDamageMod: 45, PercentAttackSpeedMod: 0.4 }, [
  "Damage",
  "AttackSpeed",
]);
const INFINITY_EDGE = itemTraitsFrom({ FlatPhysicalDamageMod: 65, FlatCritChanceMod: 0.25 }, [
  "Damage",
  "CriticalStrike",
]);
const YOUMUU = itemTraitsFrom({ FlatPhysicalDamageMod: 55 }, ["Damage", "ArmorPenetration"]);
const LIANDRY = itemTraitsFrom({ FlatHPPoolMod: 300, FlatMagicDamageMod: 70 }, [
  "Health",
  "SpellDamage",
]);
const LUDENS = itemTraitsFrom({ FlatMagicDamageMod: 100 }, ["SpellDamage", "Mana"]);
const SHURELYA = itemTraitsFrom({ FlatMagicDamageMod: 50 }, ["SpellDamage", "ManaRegen"]);
const SUNFIRE = itemTraitsFrom({ FlatHPPoolMod: 350, FlatArmorMod: 50 }, ["Health", "Armor"]);
const SOLARI = itemTraitsFrom({ FlatHPPoolMod: 200, FlatArmorMod: 25, FlatSpellBlockMod: 25 }, [
  "Health",
  "Armor",
  "SpellBlock",
]);

describe("buildArchetype", () => {
  it.each([
    ["bruiser", 8010, [TRINITY, KRAKEN]],
    ["critico", 8008, [KRAKEN, INFINITY_EDGE]],
    ["letalidade", 9923, [YOUMUU, KRAKEN]],
    ["ap-vida", 8229, [LIANDRY, LUDENS]],
    ["ap", 8112, [LUDENS, SHURELYA]],
    ["cura-escudo", 8214, [SHURELYA, SOLARI]],
    ["tanque", 8439, [SUNFIRE, SOLARI]],
    ["hibrida", 8010, [KRAKEN, LUDENS]],
  ] as const)("reconhece %s", (expected, keystone, items) => {
    expect(buildArchetype(keystone, items)?.id).toBe(expected);
  });

  it("atirador com item de vida não vira bruiser", () => {
    expect(buildArchetype(8010, [TRINITY, KRAKEN], ["Marksman", "Mage"])?.id).toBe("ad");
    expect(buildArchetype(8010, [TRINITY, INFINITY_EDGE], ["Marksman"])?.id).toBe("critico");
  });

  it("Aery com itens de dano mágico sem regeneração de mana continua AP", () => {
    expect(buildArchetype(8214, [LUDENS, LUDENS])?.id).toBe("ap");
  });

  it("sem dados dos itens, não arrisca um tipo", () => {
    expect(buildArchetype(8010, [undefined, undefined])).toBeNull();
    expect(buildArchetype(8010, [itemTraitsFrom()])).toBeNull();
  });

  it("explica o motivo da etiqueta", () => {
    expect(buildArchetype(8010, [TRINITY, KRAKEN])).toMatchObject({
      label: "Bruiser",
      reason: "dano físico com vida ou resistências",
    });
  });
});
