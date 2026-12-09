import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  championLabel,
  filterChampionsByQuery,
  normalizeChampionText,
  sortTierRows,
} from "./tier-list-filter";
import { tierRows, type StatRow, type TieredRow } from "./meta-view";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");

function source(relativePath: string): string {
  return readFileSync(join(src, relativePath), "utf8");
}

function stat(overrides: Partial<StatRow>): StatRow {
  return {
    role: "MIDDLE",
    championId: 1,
    games: 200,
    wins: 100,
    winRate: 0.5,
    pickRate: 0.1,
    wilsonLower: 0.45,
    ...overrides,
  };
}

function tiered(overrides: Partial<TieredRow>): TieredRow {
  return {
    ...stat({}),
    rank: 1,
    tier: "A",
    ...overrides,
  };
}

const NAMES = new Map<number, { name: string }>([
  [1, { name: "Ahri" }],
  [2, { name: "Zed" }],
  [3, { name: "Kai'Sa" }],
  [4, { name: "Dr. Mundo" }],
  [5, { name: "Nunu e Willump" }],
  [6, { name: "Wukong" }],
  [7, { name: "LeBlanc" }],
  [10, { name: "Teemo" }],
  [11, { name: "Téemo" }],
  [12, { name: "Ahri" }],
  [20, { name: "Aatrox" }],
  [21, { name: "Anivia" }],
  [22, { name: "Áurelion Sol" }],
]);

function nameOf(row: TieredRow): string {
  return championLabel(row.championId, NAMES);
}

describe("normalizeChampionText", () => {
  it("remove acento, apóstrofo, ponto e espaço, e ignora maiúsculas", () => {
    expect(normalizeChampionText("Kai'Sa")).toBe("kaisa");
    expect(normalizeChampionText("KAISA")).toBe("kaisa");
    expect(normalizeChampionText("Dr. Mundo")).toBe("drmundo");
    expect(normalizeChampionText("Nunu e Willump")).toBe("nunuewillump");
    expect(normalizeChampionText("Nunu & Willump")).toBe("nunuewillump");
    expect(normalizeChampionText("LeBlanc")).toBe("leblanc");
    expect(normalizeChampionText("Wukong")).toBe("wukong");
    expect(normalizeChampionText("'''")).toBe("");
  });
});

describe("filterChampionsByQuery", () => {
  const rows = tierRows([
    stat({ championId: 1, wilsonLower: 0.55, winRate: 0.58, games: 800, wins: 464 }),
    stat({ championId: 3, wilsonLower: 0.5, winRate: 0.52, games: 600, wins: 312 }),
    stat({ championId: 4, wilsonLower: 0.47, winRate: 0.51, games: 400, wins: 204 }),
    stat({ championId: 7, wilsonLower: 0.46, winRate: 0.5, games: 350, wins: 175 }),
    stat({ championId: 5, wilsonLower: null, games: 40, wins: 20, winRate: 0.5 }),
    stat({ championId: 99, wilsonLower: null, games: 12, wins: 9, winRate: 0.75 }),
  ]);

  it("compara por substring do nome exibido, sem acento e sem maiúsculas", () => {
    expect(filterChampionsByQuery(rows, NAMES, "kai").map((row) => row.championId)).toEqual([3]);
    expect(filterChampionsByQuery(rows, NAMES, "kaisa").map((row) => row.championId)).toEqual([3]);
    expect(filterChampionsByQuery(rows, NAMES, "Kai'Sa").map((row) => row.championId)).toEqual([3]);
    expect(filterChampionsByQuery(rows, NAMES, "KAISA").map((row) => row.championId)).toEqual([3]);
    expect(filterChampionsByQuery(rows, NAMES, "mundo").map((row) => row.championId)).toEqual([4]);
    expect(filterChampionsByQuery(rows, NAMES, "DR. MUNDO").map((row) => row.championId)).toEqual([
      4,
    ]);
    expect(filterChampionsByQuery(rows, NAMES, "willump").map((row) => row.championId)).toEqual([
      5,
    ]);
    expect(
      filterChampionsByQuery(rows, NAMES, "Nunu & Willump").map((row) => row.championId),
    ).toEqual([5]);
    expect(filterChampionsByQuery(rows, NAMES, "léblanc").map((row) => row.championId)).toEqual([
      7,
    ]);
  });

  it("mantém o rank e o tier da lista inteira", () => {
    const kaisa = rows.find((row) => row.championId === 3);
    const filtered = filterChampionsByQuery(rows, NAMES, "kai");

    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toBe(kaisa);
    expect(filtered[0]?.rank).toBe(kaisa?.rank);
    expect(filtered[0]?.tier).toBe(kaisa?.tier);
    expect(filtered[0]?.rank).not.toBe(1);
  });

  it("sem busca, ou com q que normaliza para vazio, devolve todas as linhas", () => {
    expect(filterChampionsByQuery(rows, NAMES, "").map((row) => row.championId)).toEqual(
      rows.map((row) => row.championId),
    );
    expect(filterChampionsByQuery(rows, NAMES, "'''")).toHaveLength(rows.length);
  });

  it("compara com Campeão {id} quando o índice não tem o nome", () => {
    expect(championLabel(99, NAMES)).toBe("Campeão 99");
    expect(filterChampionsByQuery(rows, NAMES, "campeao 99").map((row) => row.championId)).toEqual([
      99,
    ]);
    expect(filterChampionsByQuery(rows, NAMES, "99").map((row) => row.championId)).toEqual([99]);
  });

  it("pode deixar só um dos grupos", () => {
    const soPequena = filterChampionsByQuery(rows, NAMES, "willump");
    const soTier = filterChampionsByQuery(rows, NAMES, "ahri");

    expect(soPequena.every((row) => row.tier === null)).toBe(true);
    expect(soTier.every((row) => row.tier !== null)).toBe(true);
    expect(filterChampionsByQuery(rows, NAMES, "xyz")).toEqual([]);
  });

  it("não altera a lista original", () => {
    const ids = rows.map((row) => row.championId);

    filterChampionsByQuery(rows, NAMES, "kai");

    expect(rows.map((row) => row.championId)).toEqual(ids);
  });
});

describe("sortTierRows", () => {
  const ranked = [
    tiered({
      championId: 2,
      games: 300,
      wins: 180,
      winRate: 0.6,
      pickRate: 0.2,
      wilsonLower: 0.52,
      rank: 1,
      tier: "S",
    }),
    tiered({
      championId: 1,
      games: 400,
      wins: 200,
      winRate: 0.5,
      pickRate: 0.3,
      wilsonLower: 0.48,
      rank: 2,
      tier: "A",
    }),
  ];
  const small = [
    tiered({
      championId: 9,
      games: 40,
      wins: 30,
      winRate: 0.75,
      pickRate: 0.04,
      wilsonLower: null,
      rank: null,
      tier: null,
    }),
    tiered({
      championId: 8,
      games: 10,
      wins: 9,
      winRate: 0.9,
      pickRate: 0.01,
      wilsonLower: null,
      rank: null,
      tier: null,
    }),
  ];

  it("sem mudar a chave, repete a ordem do piso e dos jogos da amostra pequena", () => {
    const tieredRows = tierRows([
      stat({ championId: 2, wilsonLower: 0.52, games: 300, wins: 180, winRate: 0.6 }),
      stat({ championId: 1, wilsonLower: 0.48, games: 400, wins: 200, winRate: 0.5 }),
      stat({ championId: 9, wilsonLower: null, games: 40, wins: 30, winRate: 0.75 }),
      stat({ championId: 8, wilsonLower: null, games: 10, wins: 9, winRate: 0.9 }),
    ]);

    expect(sortTierRows(tieredRows, "piso", "desc", nameOf).map((row) => row.championId)).toEqual(
      tieredRows.map((row) => row.championId),
    );
  });

  it("ordena cada grupo por vitórias, escolha e jogos, nas duas direções", () => {
    const rows = [...ranked, ...small];

    expect(sortTierRows(rows, "vitorias", "desc", nameOf).map((row) => row.championId)).toEqual([
      2, 1, 8, 9,
    ]);
    expect(sortTierRows(rows, "vitorias", "asc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 9, 8,
    ]);
    expect(sortTierRows(rows, "escolha", "desc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 9, 8,
    ]);
    expect(sortTierRows(rows, "escolha", "asc", nameOf).map((row) => row.championId)).toEqual([
      2, 1, 8, 9,
    ]);
    expect(sortTierRows(rows, "jogos", "desc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 9, 8,
    ]);
    expect(sortTierRows(rows, "jogos", "asc", nameOf).map((row) => row.championId)).toEqual([
      2, 1, 8, 9,
    ]);
  });

  it("não deixa a amostra pequena passar à frente, nem quando a vitória é 100%", () => {
    const rows = [
      tiered({ championId: 1, winRate: 0.4, wilsonLower: 0.3, tier: "D", rank: 10, games: 500 }),
      tiered({
        championId: 2,
        winRate: 1,
        wilsonLower: null,
        tier: null,
        rank: null,
        games: 3,
        wins: 3,
      }),
    ];

    expect(sortTierRows(rows, "vitorias", "desc", nameOf).map((row) => row.championId)).toEqual([
      1, 2,
    ]);
  });

  it("ordena o nome com o collator pt-BR e desempata pela ordem do piso e pelo id", () => {
    const rows = [
      tiered({ championId: 22, wilsonLower: 0.4, rank: 3, tier: "B" }),
      tiered({ championId: 21, wilsonLower: 0.45, rank: 2, tier: "A" }),
      tiered({ championId: 20, wilsonLower: 0.5, rank: 1, tier: "S" }),
      tiered({ championId: 11, wilsonLower: 0.5, rank: 1, tier: "S" }),
      tiered({ championId: 10, wilsonLower: 0.4, rank: 4, tier: "C" }),
    ];

    expect(sortTierRows(rows, "campeao", "asc", nameOf).map((row) => row.championId)).toEqual([
      20, 21, 22, 11, 10,
    ]);
    expect(sortTierRows(rows, "campeao", "desc", nameOf).map((row) => row.championId)).toEqual([
      11, 10, 22, 21, 20,
    ]);
  });

  it("desempata números iguais pela ordem do piso e depois pelo championId", () => {
    const rows = [
      tiered({ championId: 3, winRate: 0.5, wilsonLower: 0.4, rank: 3, tier: "B" }),
      tiered({ championId: 2, winRate: 0.5, wilsonLower: 0.45, rank: 2, tier: "A" }),
      tiered({ championId: 1, winRate: 0.5, wilsonLower: 0.45, rank: 1, tier: "A" }),
    ];

    expect(sortTierRows(rows, "vitorias", "desc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 3,
    ]);
    expect(sortTierRows(rows, "vitorias", "asc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 3,
    ]);
  });

  it("no piso invertido, só o grupo com tier inverte; a amostra pequena segue por jogos", () => {
    const rows = [...ranked, ...small];

    expect(sortTierRows(rows, "piso", "asc", nameOf).map((row) => row.championId)).toEqual([
      1, 2, 9, 8,
    ]);
    expect(sortTierRows(rows, "piso", "desc", nameOf).map((row) => row.championId)).toEqual([
      2, 1, 9, 8,
    ]);
  });

  it("é estável entre duas ordenações e não altera a lista original", () => {
    const rows = [...small, ...ranked];
    const ids = rows.map((row) => row.championId);
    const once = sortTierRows(rows, "jogos", "asc", nameOf).map((row) => row.championId);
    const twice = sortTierRows(rows, "jogos", "asc", nameOf).map((row) => row.championId);

    expect(twice).toEqual(once);
    expect(rows.map((row) => row.championId)).toEqual(ids);
  });
});

describe("textos visíveis da busca e da ordenação", () => {
  it("marca a coluna ordenada com aria-sort e descreve o estado vazio", () => {
    const table = source("components/tier-table.tsx");
    const controls = source("components/tier-list-controls.tsx");

    expect(table).toContain('aria-hidden="true"');
    expect(source("lib/tier-list-params.ts")).toContain("Nenhum campeão encontrado");
    expect(controls).toContain("EMPTY_SEARCH_TITLE");
    expect(controls).toContain("Limpar busca");
    expect(controls).toContain("Buscar campeão");
    expect(controls).toContain("Ordenar por");
    expect(controls).toContain('role="search"');
    expect(controls).toContain('role="status"');
    expect(controls).toContain("lg:hidden");
  });
});
