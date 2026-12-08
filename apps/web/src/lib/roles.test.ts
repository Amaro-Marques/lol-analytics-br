import { describe, expect, it } from "vitest";
import type { StatRow } from "./meta-view";
import { inferTeamRoles, roleDistributionFrom, SMITE_SPELL_ID } from "./roles";

function row(championId: number, role: string, games: number): StatRow {
  return { championId, role, games, wins: 0, winRate: 0, pickRate: 0, wilsonLower: null };
}

const FLASH = 4;
const IGNITE = 14;

describe("roleDistributionFrom", () => {
  it("converte jogos por posição em fração dos jogos do campeão", () => {
    const distribution = roleDistributionFrom([row(1, "MIDDLE", 75), row(1, "TOP", 25)]);

    expect(distribution.get(1)).toEqual({ MIDDLE: 0.75, TOP: 0.25 });
  });

  it("ignora posição desconhecida", () => {
    const distribution = roleDistributionFrom([row(1, "MIDDLE", 10), row(1, "NONE", 10)]);

    expect(distribution.get(1)).toEqual({ MIDDLE: 0.5 });
  });
});

describe("inferTeamRoles", () => {
  const distribution = roleDistributionFrom([
    row(10, "TOP", 90),
    row(10, "MIDDLE", 10),
    row(20, "JUNGLE", 100),
    row(30, "MIDDLE", 80),
    row(30, "TOP", 20),
    row(40, "BOTTOM", 100),
    row(50, "UTILITY", 95),
    row(50, "MIDDLE", 5),
  ]);

  it("escolhe a melhor combinação pelo campeão", () => {
    const roles = inferTeamRoles(
      [40, 50, 10, 30, 20].map((championId) => ({
        championId,
        spellIds: championId === 20 ? [FLASH, SMITE_SPELL_ID] : [FLASH, IGNITE],
      })),
      distribution,
    );

    expect(roles).toEqual(["BOTTOM", "UTILITY", "TOP", "MIDDLE", "JUNGLE"]);
  });

  it("Golpear manda para a selva mesmo um campeão de rota", () => {
    const roles = inferTeamRoles(
      [
        { championId: 10, spellIds: [FLASH, SMITE_SPELL_ID] },
        { championId: 20, spellIds: [FLASH, IGNITE] },
        { championId: 30, spellIds: [FLASH, IGNITE] },
        { championId: 40, spellIds: [FLASH, IGNITE] },
        { championId: 50, spellIds: [FLASH, IGNITE] },
      ],
      distribution,
    );

    expect(roles[0]).toBe("JUNGLE");
    // Sem a selva, o caçador vai para a posição que sobra.
    expect(roles[1]).toBe("TOP");
  });

  it("devolve null para todos fora de um time de cinco", () => {
    expect(inferTeamRoles([{ championId: 10, spellIds: [] }], distribution)).toEqual([null]);
  });
});
