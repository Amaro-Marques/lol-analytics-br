import { describe, expect, it } from "vitest";
import {
  BUILD_OPTION_LIMITS,
  countBuildOptions,
  countChampionRoles,
  countSkillOptions,
  listPatchFingerprints,
  replaceChampionBuildOptions,
  replaceChampionRoleStats,
  SKILL_OPTION_LIMITS,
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

describe("listPatchFingerprints", () => {
  it("lista os patches da região com a contagem e a última ingestão, sem repetir", async () => {
    const db = await seed();

    const br1 = await listPatchFingerprints(db, "br1");
    expect(br1.map((row) => row.patch).sort()).toEqual(["16.22", "16.23"]);
    expect(br1.find((row) => row.patch === "16.23")).toMatchObject({ matchCount: 2 });
    expect(br1.find((row) => row.patch === "16.22")).toMatchObject({ matchCount: 1 });
    expect(br1.every((row) => row.maxIngestedAt.length > 0)).toBe(true);

    const kr = await listPatchFingerprints(db, "kr");
    expect(kr).toHaveLength(1);
    expect(kr[0]).toMatchObject({ patch: "16.23", matchCount: 1 });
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
    // Runas fora do formato: sem runa principal, fica fora das builds mesmo com dois itens completos.
    buildParticipant("BR1_10", "g4", false, {
      spells: [4, 14],
      runes: {},
      items: [3078, 3053, 0, 0, 0, 0, 3340],
    }),
  ]);
  // Outro patch, que não pode entrar na contagem do 16.23.
  await saveMatch(db, matchRow("BR1_11", "16.22"), [
    buildParticipant(
      "BR1_11",
      "g5",
      true,
      { spells: [4, 6], runes: GRASP_PAGE, items: [3071, 3053, 0, 0, 0, 0, 0] },
      "16.22",
    ),
  ]);
  return db;
}

type Counts = Awaited<ReturnType<typeof countBuildOptions>>;

/** Opções de um tipo; com `build`, só as dessa build. */
function optionsOf(counts: Counts, kind: string, build?: readonly number[]) {
  return counts
    .filter(
      (row) => row.kind === kind && (build === undefined || row.build.join() === build.join()),
    )
    .map((row) => ({ ids: row.ids, games: row.games, wins: row.wins }));
}

const CONQUEROR_IDS = [8000, 8010, 9111, 9104, 8299, 8400, 8444, 8451, 5008, 5008, 5001];
const GRASP_IDS = [8400, 8437, 8446, 8429, 8451, 8000, 9111, 9104, 5008, 5008, 5001];

describe("countBuildOptions", () => {
  it("conta builds de runa principal e par de itens completos, só no patch pedido", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);
    const builds = optionsOf(counts, "build");

    // g1 e g2 (Conquistador) terminaram com Sterak, Trinity e Dança: três pares cada.
    expect(builds.slice(0, 3)).toEqual([
      { ids: [8010, 3053, 3078], games: 2, wins: 1 },
      { ids: [8010, 3053, 6333], games: 2, wins: 1 },
      { ids: [8010, 3078, 6333], games: 2, wins: 1 },
    ]);
    // A partida de 16.22 com Aperto, Cutelo e Sterak não entra.
    expect(builds).toContainEqual({ ids: [8437, 3053, 3071], games: 1, wins: 1 });
    expect(counts.every((row) => row.role === "TOP" && row.championId === 86)).toBe(true);
    expect(
      counts
        .filter((row) => row.kind === "build")
        .every((row) => row.build.join() === row.ids.join()),
    ).toBe(true);
  });

  it("guarda só as builds mais jogadas de cada campeão e posição", async () => {
    const db = await seedBuilds();

    const builds = optionsOf(await countBuildOptions(db, "br1", "16.23", ITEMS), "build");

    // São 9 builds (3 de Conquistador e 6 de Aperto); no empate, a de ids maiores fica de fora.
    expect(builds).toHaveLength(BUILD_OPTION_LIMITS.build);
    expect(builds.map((row) => row.ids)).not.toContainEqual([8437, 3078, 6333]);
  });

  it("conta runas, feitiços, botas e os outros itens dentro de cada build", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);
    const conqueror = [8010, 3053, 3078];
    const grasp = [8437, 3053, 3078];

    expect(optionsOf(counts, "rune_page", conqueror)).toEqual([
      { ids: CONQUEROR_IDS, games: 2, wins: 1 },
    ]);
    expect(optionsOf(counts, "spells", conqueror)).toEqual([{ ids: [4, 14], games: 2, wins: 1 }]);
    expect(optionsOf(counts, "boots", conqueror)).toEqual([
      { ids: [3047], games: 1, wins: 1 },
      { ids: [3111], games: 1, wins: 0 },
    ]);
    // Os dois itens da build não se repetem entre os outros itens.
    expect(optionsOf(counts, "item", conqueror)).toEqual([{ ids: [6333], games: 2, wins: 1 }]);

    expect(optionsOf(counts, "rune_page", grasp)).toEqual([{ ids: GRASP_IDS, games: 1, wins: 1 }]);
    expect(optionsOf(counts, "spells", grasp)).toEqual([{ ids: [4, 12], games: 1, wins: 1 }]);
    expect(optionsOf(counts, "item", grasp)).toEqual([
      { ids: [3071], games: 1, wins: 1 },
      { ids: [6333], games: 1, wins: 1 },
    ]);
  });

  it("deixa de fora runas fora do formato, itens que não são completos e o amuleto", async () => {
    const db = await seedBuilds();

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    // g4 (sem runas) não tem build; Lâmina de Doran (1055) e o amuleto (3340) nunca aparecem.
    const spellGames = counts
      .filter((row) => row.kind === "spells")
      .reduce((sum, row) => sum + row.games, 0);
    const buildGames = counts
      .filter((row) => row.kind === "build")
      .reduce((sum, row) => sum + row.games, 0);
    expect(spellGames).toBe(buildGames);
    expect(
      counts
        .filter((row) => row.kind === "item")
        .every((row) => ITEMS.completed.includes(row.ids[0] ?? 0)),
    ).toBe(true);
  });

  it("guarda no máximo o limite de opções de cada tipo dentro da build", async () => {
    const db = await createTestDatabase();
    const many = Array.from({ length: 5 }, (_, index) => index);
    await saveMatch(
      db,
      matchRow("BR1_20", "16.23"),
      many.map((index) =>
        buildParticipant("BR1_20", `m${index}`, true, {
          spells: [4, 20 + index],
          runes: CONQUEROR_PAGE,
          items: [3078, 3053],
        }),
      ),
    );

    const counts = await countBuildOptions(db, "br1", "16.23", ITEMS);

    expect(optionsOf(counts, "build")).toEqual([{ ids: [8010, 3053, 3078], games: 5, wins: 5 }]);
    expect(optionsOf(counts, "spells")).toHaveLength(BUILD_OPTION_LIMITS.spells);
  });
});

describe("countSkillOptions", () => {
  // Q no máximo no nível 9, E no 13, W por último.
  const Q_E_W = "QEWQQRQEQEREEWWRWW";
  // E no máximo no nível 9, Q no 13 e W com só três pontos no 15.
  const E_Q_W = "EQWEEREQEQRQQWW";

  function withSkills(
    matchId: string,
    puuid: string,
    skillOrder: string | null,
    win: boolean,
    patch = "16.23",
  ): ParticipantInsert {
    return { ...participant(matchId, puuid, 103, "MIDDLE", win, patch), skillOrder };
  }

  const optionsOf = (counts: Awaited<ReturnType<typeof countSkillOptions>>, kind: string) =>
    counts
      .filter((count) => count.kind === kind)
      .map(({ ids, games, wins }) => ({ ids, games, wins }));

  it("conta os primeiros pontos e a ordem de máximo de quem chegou ao nível 13", async () => {
    const db = await createTestDatabase();
    await saveMatch(db, matchRow("BR1_1", "16.23"), [
      withSkills("BR1_1", "p1", Q_E_W, true),
      withSkills("BR1_1", "p2", Q_E_W.slice(0, 13), false),
      withSkills("BR1_1", "p3", E_Q_W, true),
      withSkills("BR1_1", "p4", Q_E_W.slice(0, 12), true),
      withSkills("BR1_1", "p5", null, true),
    ]);
    await saveMatch(db, matchRow("BR1_2", "16.22"), [
      withSkills("BR1_2", "p6", E_Q_W, true, "16.22"),
    ]);

    const counts = await countSkillOptions(db, "br1", "16.23");

    expect(counts.every((count) => count.build.length === 0)).toBe(true);
    expect(counts.every((count) => count.role === "MIDDLE" && count.championId === 103)).toBe(true);
    expect(optionsOf(counts, "skill_order")).toEqual([
      { ids: [1, 3, 2, 1, 1, 4, 1, 3, 1, 3, 4, 3, 3], games: 2, wins: 1 },
      { ids: [3, 1, 2, 3, 3, 4, 3, 1, 3, 1, 4, 1, 1], games: 1, wins: 1 },
    ]);
    expect(optionsOf(counts, "skill_max")).toEqual([
      { ids: [1, 3, 2], games: 2, wins: 1 },
      { ids: [3, 1, 2], games: 1, wins: 1 },
    ]);
  });

  it("guarda os caminhos mais jogados e todas as ordens de máximo", async () => {
    const db = await createTestDatabase();
    const orders = [Q_E_W, E_Q_W, "WQEWWRWQWQRQQEE", "QWEQQRQWQWRWWEE"];
    await saveMatch(
      db,
      matchRow("BR1_1", "16.23"),
      orders.map((order, index) => withSkills("BR1_1", `p${index}`, order, true)),
    );

    const counts = await countSkillOptions(db, "br1", "16.23");

    expect(optionsOf(counts, "skill_order")).toHaveLength(SKILL_OPTION_LIMITS.skill_order);
    // Quatro ordens de máximo diferentes, todas guardadas: a soma dá os quatro jogos da amostra.
    expect(optionsOf(counts, "skill_max").map((option) => option.ids)).toEqual([
      [1, 2, 3],
      [1, 3, 2],
      [2, 1, 3],
      [3, 1, 2],
    ]);
  });
});

describe("replaceChampionBuildOptions", () => {
  function optionRow(patch: string, games: number) {
    return {
      region: "br1",
      patch,
      role: "TOP",
      championId: 86,
      build: [8010, 3053, 3078],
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
    // 9.000 linhas de 9 colunas dariam 81.000 parâmetros num insert só (o limite é 65.535).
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
