import { describe, expect, it } from "vitest";
import {
  BUILD_OPTION_LIMITS,
  countBuildOptions,
  countChampionRoles,
  listPatches,
  replaceChampionBuildOptions,
  replaceChampionRoleStats,
} from "./aggregation";
import { type MatchInsert, type ParticipantInsert, saveMatch } from "./ingestion";
import { championBuildOptions, championRoleStats } from "./schema";
import { createTestDatabase } from "./testing";

function matchRow(matchId: string, patch: string, region = "br1"): MatchInsert {
  return {
    matchId,
    region,
    queueId: 420,
    patch,
    gameVersion: `${patch}.1`,
    durationSeconds: 1800,
    startedAt: new Date("2026-12-01T00:00:00Z"),
    winnerTeamId: 100,
  };
}

function participant(
  matchId: string,
  puuid: string,
  championId: number,
  role: string | null,
  win: boolean,
  patch = "16.23",
  region = "br1",
): ParticipantInsert {
  return {
    matchId,
    region,
    patch,
    puuid,
    teamId: 100,
    championId,
    role,
    spells: [4, 14],
    runes: {},
    items: [],
    win,
  };
}

async function seed() {
  const db = await createTestDatabase();
  await saveMatch(db, matchRow("BR1_1", "16.23"), [
    participant("BR1_1", "p1", 103, "MIDDLE", true),
    participant("BR1_1", "p2", 238, "MIDDLE", false),
    participant("BR1_1", "p3", 222, "BOTTOM", true),
    participant("BR1_1", "p4", 157, null, false),
  ]);
  await saveMatch(db, matchRow("BR1_2", "16.23"), [
    participant("BR1_2", "p5", 103, "MIDDLE", false),
  ]);
  await saveMatch(db, matchRow("BR1_3", "16.22"), [
    participant("BR1_3", "p6", 103, "MIDDLE", true, "16.22"),
  ]);
  await saveMatch(db, matchRow("KR1_1", "16.23", "kr"), [
    participant("KR1_1", "p7", 103, "MIDDLE", true, "16.23", "kr"),
  ]);
  return db;
}

function statRow(
  patch: string,
  role: string,
  championId: number,
  games: number,
  wins: number,
): typeof championRoleStats.$inferInsert {
  return {
    region: "br1",
    patch,
    role,
    championId,
    games,
    wins,
    winRate: (wins / games).toFixed(4),
    pickRate: "0.5000",
    wilsonLower: null,
  };
}

describe("listPatches", () => {
  it("lista os patches da região, sem repetir", async () => {
    const db = await seed();

    expect((await listPatches(db, "br1")).sort()).toEqual(["16.22", "16.23"]);
    expect(await listPatches(db, "kr")).toEqual(["16.23"]);
  });
});

describe("countChampionRoles", () => {
  it("conta jogos e vitórias por posição e campeão, só do patch e da região pedidos", async () => {
    const db = await seed();

    const counts = await countChampionRoles(db, "br1", "16.23");

    // Ahri aparece 2 vezes no patch 16.23 da br1; as de 16.22 e da kr ficam de fora.
    expect(counts).toHaveLength(3);
    expect(counts).toEqual(
      expect.arrayContaining([
        { role: "MIDDLE", championId: 103, games: 2, wins: 1 },
        { role: "MIDDLE", championId: 238, games: 1, wins: 0 },
        { role: "BOTTOM", championId: 222, games: 1, wins: 1 },
      ]),
    );
  });

  it("deixa de fora participantes sem posição", async () => {
    const db = await seed();

    const counts = await countChampionRoles(db, "br1", "16.23");

    expect(counts.find((row) => row.championId === 157)).toBeUndefined();
  });
});

describe("replaceChampionRoleStats", () => {
  it("substitui só as linhas do (região, patch) informado", async () => {
    const db = await seed();
    await replaceChampionRoleStats(db, "br1", "16.23", [statRow("16.23", "MIDDLE", 103, 2, 1)]);
    await replaceChampionRoleStats(db, "br1", "16.22", [statRow("16.22", "MIDDLE", 103, 1, 1)]);

    await replaceChampionRoleStats(db, "br1", "16.23", [
      statRow("16.23", "MIDDLE", 103, 3, 2),
      statRow("16.23", "BOTTOM", 222, 1, 1),
    ]);

    const rows = await db.select().from(championRoleStats);
    const patch1623 = rows.filter((row) => row.patch === "16.23");
    expect(patch1623.map((row) => [row.role, row.championId, row.games]).sort()).toEqual([
      ["BOTTOM", 222, 1],
      ["MIDDLE", 103, 3],
    ]);
    expect(rows.filter((row) => row.patch === "16.22")).toHaveLength(1);
  });

  it("é idempotente: reexecutar com as mesmas linhas não duplica nada", async () => {
    const db = await seed();
    const rows = [statRow("16.23", "MIDDLE", 103, 2, 1)];

    await replaceChampionRoleStats(db, "br1", "16.23", rows);
    await replaceChampionRoleStats(db, "br1", "16.23", rows);

    expect(await db.select().from(championRoleStats)).toHaveLength(1);
  });

  it("apaga o patch quando não sobra nenhuma linha para ele", async () => {
    const db = await seed();
    await replaceChampionRoleStats(db, "br1", "16.23", [statRow("16.23", "MIDDLE", 103, 2, 1)]);

    await replaceChampionRoleStats(db, "br1", "16.23", []);

    expect(await db.select().from(championRoleStats)).toHaveLength(0);
  });
});

/** Runas no formato que a ingestão grava (perks da MATCH-V5, sem os campos que não usamos). */
function runePage(
  primaryStyle: number,
  primary: readonly number[],
  secondaryStyle: number,
  secondary: readonly number[],
  shards: readonly [number, number, number],
) {
  const selections = (perks: readonly number[]) => perks.map((perk) => ({ perk }));
  return {
    statPerks: { offense: shards[0], flex: shards[1], defense: shards[2] },
    styles: [
      { style: primaryStyle, selections: selections(primary) },
      { style: secondaryStyle, selections: selections(secondary) },
    ],
  };
}

const CONQUEROR_PAGE = runePage(
  8000,
  [8010, 9111, 9104, 8299],
  8400,
  [8444, 8451],
  [5008, 5008, 5001],
);
const GRASP_PAGE = runePage(8400, [8437, 8446, 8429, 8451], 8000, [9111, 9104], [5008, 5008, 5001]);

function buildParticipant(
  matchId: string,
  puuid: string,
  win: boolean,
  build: { spells: number[]; runes: unknown; items: number[] },
  patch = "16.23",
): ParticipantInsert {
  return { ...participant(matchId, puuid, 86, "TOP", win, patch), ...build };
}

/** 3078 Trinity, 6333 Dança da Morte, 3053 Sterak e 3071 Cutelo são completos; 3047 e 3111 são botas. */
const ITEMS = { completed: [3053, 3071, 3078, 6333], boots: [3047, 3111] };

async function seedBuilds() {
  const db = await createTestDatabase();
  await saveMatch(db, matchRow("BR1_10", "16.23"), [
    buildParticipant("BR1_10", "g1", true, {
      spells: [14, 4],
      runes: CONQUEROR_PAGE,
      // 1055 (Lâmina de Doran) não é completo; 3340 no último espaço é o amuleto.
      items: [3078, 3047, 6333, 3053, 1055, 0, 3340],
    }),
    buildParticipant("BR1_10", "g2", false, {
      spells: [4, 14],
      runes: CONQUEROR_PAGE,
      items: [3078, 3111, 6333, 3053, 0, 0, 3340],
    }),
    buildParticipant("BR1_10", "g3", true, {
      spells: [4, 12],
      runes: GRASP_PAGE,
      items: [3071, 3047, 3078, 3053, 6333, 0, 3340],
    }),
    // Runas fora do formato: fica de fora das runas, mas conta nos feitiços.
    buildParticipant("BR1_10", "g4", false, { spells: [4, 14], runes: {}, items: [] }),
  ]);
  // Outro patch, que não pode entrar na contagem do 16.23.
  await saveMatch(db, matchRow("BR1_11", "16.22"), [
    buildParticipant(
      "BR1_11",
      "g5",
      true,
      { spells: [4, 6], runes: GRASP_PAGE, items: [3071, 0, 0, 0, 0, 0, 0] },
      "16.22",
    ),
  ]);
  return db;
}

function optionsOf(counts: Awaited<ReturnType<typeof countBuildOptions>>, kind: string) {
  return counts
    .filter((row) => row.kind === kind)
    .map((row) => ({ ids: row.ids, games: row.games, wins: row.wins }));
}

describe("countBuildOptions", () => {
  it("conta feitiços sem importar a ordem, e só no patch pedido", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    expect(optionsOf(counts, "spells")).toEqual([
      { ids: [4, 14], games: 3, wins: 1 },
      { ids: [4, 12], games: 1, wins: 1 },
    ]);
    expect(counts.every((row) => row.role === "TOP" && row.championId === 86)).toBe(true);
  });

  it("monta a página de runas completa e a runa principal, ignorando runas fora do formato", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    expect(optionsOf(counts, "rune_page")).toEqual([
      {
        ids: [8000, 8010, 9111, 9104, 8299, 8400, 8444, 8451, 5008, 5008, 5001],
        games: 2,
        wins: 1,
      },
      {
        ids: [8400, 8437, 8446, 8429, 8451, 8000, 9111, 9104, 5008, 5008, 5001],
        games: 1,
        wins: 1,
      },
    ]);
    expect(optionsOf(counts, "keystone")).toEqual([
      { ids: [8010], games: 2, wins: 1 },
      { ids: [8437], games: 1, wins: 1 },
    ]);
  });

  it("conta botas, itens completos e trios de itens completos, sem o amuleto", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    expect(optionsOf(counts, "boots")).toEqual([
      { ids: [3047], games: 2, wins: 2 },
      { ids: [3111], games: 1, wins: 0 },
    ]);
    expect(optionsOf(counts, "item")).toEqual([
      { ids: [3053], games: 3, wins: 2 },
      { ids: [3078], games: 3, wins: 2 },
      { ids: [6333], games: 3, wins: 2 },
      { ids: [3071], games: 1, wins: 1 },
    ]);
    // Os três terminaram com Sterak, Trinity e Dança; o terceiro também tinha o Cutelo.
    expect(optionsOf(counts, "core")[0]).toEqual({ ids: [3053, 3078, 6333], games: 3, wins: 2 });
    expect(optionsOf(counts, "core")).toHaveLength(3);
  });

  it("sem os grupos de itens, conta só runas e feitiços", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", null);

    expect(new Set(counts.map((row) => row.kind))).toEqual(
      new Set(["spells", "keystone", "rune_page"]),
    );
  });

  it("guarda no máximo o limite de opções de cada tipo", async () => {
    const db = await createTestDatabase();
    const many = Array.from({ length: 12 }, (_, index) => index);
    await saveMatch(
      db,
      matchRow("BR1_20", "16.23"),
      many.map((index) =>
        buildParticipant("BR1_20", `m${index}`, true, {
          spells: [4, 20 + index],
          runes: {},
          items: [],
        }),
      ),
    );

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    expect(optionsOf(counts, "spells")).toHaveLength(BUILD_OPTION_LIMITS.spells);
  });
});

describe("replaceChampionBuildOptions", () => {
  function optionRow(patch: string, games: number) {
    return {
      region: "br1",
      patch,
      role: "TOP",
      championId: 86,
      kind: "spells" as const,
      ids: [4, 14],
      games,
      wins: 1,
    };
  }

  it("substitui só as opções do (região, patch) informado", async () => {
    const db = await createTestDatabase();
    await replaceChampionBuildOptions(db, "br1", "16.22", [optionRow("16.22", 5)]);
    await replaceChampionBuildOptions(db, "br1", "16.23", [optionRow("16.23", 5)]);

    await replaceChampionBuildOptions(db, "br1", "16.23", [optionRow("16.23", 9)]);

    const rows = await db.select().from(championBuildOptions);
    expect(rows.map((row) => [row.patch, row.games]).sort()).toEqual([
      ["16.22", 5],
      ["16.23", 9],
    ]);
  });

  it("grava em partes quando as linhas passam do limite de parâmetros de uma consulta", async () => {
    const db = await createTestDatabase();
    // 9.000 linhas de 8 colunas dariam 72.000 parâmetros num insert só (o limite é 65.535).
    const rows = Array.from({ length: 9000 }, (_, index) => ({
      ...optionRow("16.23", 1),
      championId: index,
    }));

    await replaceChampionBuildOptions(db, "br1", "16.23", rows);

    expect(await db.select().from(championBuildOptions)).toHaveLength(9000);
  });

  it("recusa um tipo de opção desconhecido", async () => {
    const db = await createTestDatabase();

    await expect(
      replaceChampionBuildOptions(db, "br1", "16.23", [
        { ...optionRow("16.23", 1), kind: "skins" as never },
      ]),
    ).rejects.toThrow();
  });
});
