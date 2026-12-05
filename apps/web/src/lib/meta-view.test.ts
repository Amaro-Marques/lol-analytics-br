import { describe, expect, it } from "vitest";
import { versionForPatch } from "./ddragon";
import { formatWilson, groupByRole, rankRows, sampleLabel, type StatRow } from "./meta-view";

function row(overrides: Partial<StatRow>): StatRow {
  return {
    role: "TOP",
    championId: 1,
    games: 100,
    wins: 50,
    winRate: 0.5,
    pickRate: 0.1,
    wilsonLower: null,
    ...overrides,
  };
}

describe("rankRows", () => {
  it("coloca primeiro os limites de Wilson, do maior para o menor", () => {
    const ranked = rankRows([
      row({ championId: 1, wilsonLower: 0.48 }),
      row({ championId: 2, wilsonLower: 0.52 }),
      row({ championId: 3, games: 90 }),
    ]);

    expect(ranked.map((item) => item.championId)).toEqual([2, 1, 3]);
  });

  it("ordena a amostra abaixo do mínimo pelo número de jogos", () => {
    const ranked = rankRows([row({ championId: 1, games: 10 }), row({ championId: 2, games: 40 })]);

    expect(ranked.map((item) => item.championId)).toEqual([2, 1]);
  });

  it("não altera a lista original", () => {
    const input = [row({ championId: 1, games: 10 }), row({ championId: 2, games: 40 })];

    rankRows(input);

    expect(input.map((item) => item.championId)).toEqual([1, 2]);
  });
});

describe("groupByRole", () => {
  it("agrupa na ordem das posições e descarta as posições vazias", () => {
    const groups = groupByRole([
      row({ role: "UTILITY", championId: 3 }),
      row({ role: "TOP", championId: 1 }),
      row({ role: "TOP", championId: 2, games: 200 }),
    ]);

    expect(groups.map((group) => group.role)).toEqual(["TOP", "UTILITY"]);
    expect(groups[0]?.rows.map((item) => item.championId)).toEqual([2, 1]);
  });
});

describe("formatação", () => {
  it("mostra traço quando não há limite de Wilson", () => {
    expect(formatWilson(null)).toBe("—");
  });

  it("formata a fração como percentual com uma casa decimal", () => {
    expect(formatWilson(0.5234)).toContain("52,3");
  });

  it("rotula a amostra pela presença do limite de Wilson", () => {
    expect(sampleLabel(row({ wilsonLower: 0.5 }))).toBe("Suficiente");
    expect(sampleLabel(row({ wilsonLower: null }))).toBe("Abaixo do mínimo");
  });
});

describe("versionForPatch", () => {
  it("escolhe a versão do patch, não a primeira da lista", () => {
    expect(versionForPatch(["16.24.1", "16.23.1", "16.22.1"], "16.23")).toBe("16.23.1");
  });

  it("não confunde o patch 16.2 com o 16.23", () => {
    expect(versionForPatch(["16.23.1", "16.2.1"], "16.2")).toBe("16.2.1");
  });

  it("cai para a versão mais recente quando nenhuma casa", () => {
    expect(versionForPatch(["16.24.1", "16.23.1"], "16.99")).toBe("16.24.1");
  });
});
