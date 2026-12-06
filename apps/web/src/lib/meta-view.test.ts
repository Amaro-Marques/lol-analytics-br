import { describe, expect, it } from "vitest";
import {
  type BuildOptionRow,
  formatWilson,
  groupByRole,
  featuredRunePage,
  isEmptyBuild,
  metaWinRateTone,
  rankRows,
  roleBuildFrom,
  runePageFrom,
  sampleLabel,
  selectedRole,
  type StatRow,
  tierRows,
} from "./meta-view";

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

describe("tierRows", () => {
  it("dá tier pela posição no ranking de Wilson e deixa a amostra pequena sem tier", () => {
    // Dez campeões com amostra: o 1º é S, do 2º ao 3º A, do 4º ao 6º B, do 7º ao 9º C e o 10º D.
    const sufficient = Array.from({ length: 10 }, (_, index) =>
      row({ championId: index + 1, wilsonLower: 0.6 - index * 0.01 }),
    );
    const tiered = tierRows([...sufficient, row({ championId: 99, games: 30 })]);

    expect(tiered.map((item) => item.tier)).toEqual([
      "S",
      "A",
      "A",
      "B",
      "B",
      "B",
      "C",
      "C",
      "C",
      "D",
      null,
    ]);
    expect(tiered[0]?.rank).toBe(1);
    expect(tiered.at(-1)).toMatchObject({ championId: 99, rank: null, tier: null });
  });

  it("com um só campeão com amostra, ele é S", () => {
    expect(tierRows([row({ wilsonLower: 0.5 })])[0]?.tier).toBe("S");
  });
});

describe("metaWinRateTone", () => {
  it("pinta de verde a partir de 52% e de vermelho abaixo de 48%", () => {
    expect(metaWinRateTone(0.52, 100)).toBe("good");
    expect(metaWinRateTone(0.5, 100)).toBe("neutral");
    expect(metaWinRateTone(0.479, 100)).toBe("bad");
  });

  it("fica neutro com poucos jogos", () => {
    expect(metaWinRateTone(0.7, 19)).toBe("neutral");
  });
});

describe("selectedRole", () => {
  it("usa a posição pedida quando ela tem dados, sem diferenciar maiúsculas", () => {
    expect(selectedRole("middle", ["TOP", "MIDDLE"])).toBe("MIDDLE");
  });

  it("cai na primeira posição disponível", () => {
    expect(selectedRole("JUNGLE", ["TOP", "MIDDLE"])).toBe("TOP");
    expect(selectedRole(undefined, ["MIDDLE"])).toBe("MIDDLE");
  });
});

describe("runePageFrom", () => {
  it("separa árvores, runas e fragmentos", () => {
    expect(
      runePageFrom([8000, 8010, 9111, 9104, 8299, 8400, 8444, 8451, 5008, 5008, 5001]),
    ).toEqual({
      primaryStyle: 8000,
      primary: [8010, 9111, 9104, 8299],
      secondaryStyle: 8400,
      secondary: [8444, 8451],
      shards: [5008, 5008, 5001],
    });
  });

  it("recusa um formato diferente", () => {
    expect(runePageFrom([8010])).toBeNull();
  });
});

describe("roleBuildFrom", () => {
  const option = (kind: string, ids: number[], games: number, wins: number): BuildOptionRow => ({
    role: "TOP",
    kind,
    ids,
    games,
    wins,
  });

  it("calcula escolha e vitória de cada opção e ordena das mais jogadas", () => {
    const build = roleBuildFrom(
      [
        option("boots", [3111], 20, 8),
        option("boots", [3047], 60, 33),
        option("item", [3078], 90, 50),
      ],
      100,
    );

    expect(build.boots.map((choice) => choice.value)).toEqual([3047, 3111]);
    expect(build.boots[0]).toMatchObject({ games: 60, pickRate: 0.6, winRate: 0.55 });
    expect(build.items[0]?.value).toBe(3078);
    expect(isEmptyBuild(build)).toBe(false);
  });

  it("ignora páginas de runas fora do formato e reconhece a build vazia", () => {
    const build = roleBuildFrom([option("rune_page", [1, 2, 3], 10, 5)], 10);

    expect(build.runePages).toEqual([]);
    expect(isEmptyBuild(build)).toBe(true);
  });
});

describe("featuredRunePage", () => {
  const option = (kind: string, ids: number[], games: number): BuildOptionRow => ({
    role: "TOP",
    kind,
    ids,
    games,
    wins: games / 2,
  });
  const page = (keystone: number, shard: number) => [
    8000,
    keystone,
    9111,
    9104,
    8299,
    8400,
    8444,
    8451,
    5008,
    5008,
    shard,
  ];

  it("escolhe a página mais usada da runa principal mais escolhida", () => {
    // Avanço da Tempestade tem a página exata mais usada, mas Conquistador é mais escolhido.
    const build = roleBuildFrom(
      [
        option("keystone", [8010], 35),
        option("keystone", [8230], 20),
        option("rune_page", page(8230, 5001), 20),
        option("rune_page", page(8010, 5001), 12),
        option("rune_page", page(8010, 5011), 10),
      ],
      100,
    );

    expect(featuredRunePage(build)?.value.primary[0]).toBe(8010);
    expect(featuredRunePage(build)?.games).toBe(12);
  });

  it("sem página da runa principal, usa a página mais usada", () => {
    const build = roleBuildFrom(
      [option("keystone", [8010], 35), option("rune_page", page(8230, 5001), 20)],
      100,
    );

    expect(featuredRunePage(build)?.value.primary[0]).toBe(8230);
  });
});
