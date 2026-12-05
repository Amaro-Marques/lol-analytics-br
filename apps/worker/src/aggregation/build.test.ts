import { describe, expect, it } from "vitest";
import { buildChampionRoleStats } from "./build";

const counts = [
  { role: "MIDDLE", championId: 103, games: 100, wins: 60 },
  { role: "MIDDLE", championId: 238, games: 50, wins: 20 },
  { role: "BOTTOM", championId: 222, games: 4, wins: 3 },
];

function rowFor(role: string, championId: number, rows: ReturnType<typeof buildChampionRoleStats>) {
  const row = rows.find((item) => item.role === role && item.championId === championId);
  if (!row) throw new Error(`linha ausente: ${role} ${championId}`);
  return row;
}

describe("buildChampionRoleStats", () => {
  const rows = buildChampionRoleStats({
    region: "br1",
    patch: "16.23",
    counts,
    minSampleGames: 100,
  });

  it("grava região, patch, contagens e a taxa de vitória", () => {
    const ahri = rowFor("MIDDLE", 103, rows);

    expect(ahri).toMatchObject({
      region: "br1",
      patch: "16.23",
      role: "MIDDLE",
      championId: 103,
      games: 100,
      wins: 60,
      winRate: "0.6000",
    });
  });

  it("calcula a taxa de escolha como fração dos jogos da mesma posição", () => {
    // MIDDLE tem 150 jogos no total: 100 de Ahri e 50 de Zed.
    expect(rowFor("MIDDLE", 103, rows).pickRate).toBe("0.6667");
    expect(rowFor("MIDDLE", 238, rows).pickRate).toBe("0.3333");
    // BOTTOM tem só um campeão nesta amostra.
    expect(rowFor("BOTTOM", 222, rows).pickRate).toBe("1.0000");
  });

  it("calcula o limite de Wilson acima da amostra mínima", () => {
    // 60 vitórias em 100 jogos: o limite inferior de Wilson fica perto de 0.502.
    expect(Number(rowFor("MIDDLE", 103, rows).wilsonLower)).toBeCloseTo(0.502, 3);
  });

  it("deixa o limite de Wilson nulo abaixo da amostra mínima", () => {
    expect(rowFor("MIDDLE", 238, rows).wilsonLower).toBeNull();
    expect(rowFor("BOTTOM", 222, rows).wilsonLower).toBeNull();
  });

  it("devolve uma linha por (posição, campeão), sem somar posições diferentes", () => {
    expect(rows).toHaveLength(3);
  });
});
