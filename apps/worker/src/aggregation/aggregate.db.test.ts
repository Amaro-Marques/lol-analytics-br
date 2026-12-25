import type * as Aggregation from "@lol/db/aggregation";
import { championBuildOptions, championRoleStats } from "@lol/db/schema";
import {
  AGGREGATE_KIND,
  clearAggregateCursors,
  getIngestionCursor,
  type MatchInsert,
  type ParticipantInsert,
  saveMatch,
  setIngestionCursor,
} from "@lol/db/ingestion";
import { createTestDatabase } from "@lol/db/testing";
import { describe, expect, it, vi } from "vitest";
import { aggregateRegion } from "./aggregate";

const replaceCalls = vi.hoisted(() => ({ role: 0, build: 0 }));

vi.mock("@lol/db/aggregation", async (importOriginal) => {
  const actual = (await importOriginal()) as typeof Aggregation;
  return {
    ...actual,
    replaceChampionRoleStats: (
      ...args: Parameters<typeof actual.replaceChampionRoleStats>
    ): ReturnType<typeof actual.replaceChampionRoleStats> => {
      replaceCalls.role += 1;
      return actual.replaceChampionRoleStats(...args);
    },
    replaceChampionBuildOptions: (
      ...args: Parameters<typeof actual.replaceChampionBuildOptions>
    ): ReturnType<typeof actual.replaceChampionBuildOptions> => {
      replaceCalls.build += 1;
      return actual.replaceChampionBuildOptions(...args);
    },
  };
});

const ITEM_GROUPS = { completed: [3078, 6333], boots: [3047] };
const ITEMS = async () => ITEM_GROUPS;

/** Eletrocutar (8112) na Dominação, com Feitiçaria de secundária. */
const ELECTROCUTE_PAGE = {
  statPerks: { offense: 5008, flex: 5008, defense: 5001 },
  styles: [
    { style: 8100, selections: [{ perk: 8112 }, { perk: 8126 }, { perk: 8138 }, { perk: 8135 }] },
    { style: 8200, selections: [{ perk: 8226 }, { perk: 8210 }] },
  ],
};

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
  role: string,
  win: boolean,
  patch: string,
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
    runes: ELECTROCUTE_PAGE,
    items: [3078, 3047, 6333, 0, 0, 0, 3340],
    skillOrder: "QEWQQRQEQEREEWWRWW",
    win,
  };
}

async function seededDatabase() {
  const db = await createTestDatabase();
  // Ahri (103) na mid: 3 jogos e 2 vitórias no 16.23. Zed (238) na mid: 1 jogo.
  await saveMatch(db, matchRow("BR1_1", "16.23"), [
    participant("BR1_1", "p1", 103, "MIDDLE", true, "16.23"),
    participant("BR1_1", "p2", 238, "MIDDLE", false, "16.23"),
  ]);
  await saveMatch(db, matchRow("BR1_2", "16.23"), [
    participant("BR1_2", "p3", 103, "MIDDLE", true, "16.23"),
  ]);
  await saveMatch(db, matchRow("BR1_3", "16.23"), [
    participant("BR1_3", "p4", 103, "MIDDLE", false, "16.23"),
  ]);
  // Outro patch e outra região não podem entrar na agregação do 16.23 da br1.
  await saveMatch(db, matchRow("BR1_4", "16.22"), [
    participant("BR1_4", "p5", 103, "MIDDLE", false, "16.22"),
  ]);
  await saveMatch(db, matchRow("KR1_1", "16.23", "kr"), [
    participant("KR1_1", "p6", 103, "MIDDLE", true, "16.23", "kr"),
  ]);
  return db;
}

describe("aggregateRegion", () => {
  it("calcula as linhas de cada patch da região, com amostra mínima de 2 jogos", async () => {
    const db = await seededDatabase();

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(result.patches.map((item) => item.patch).sort()).toEqual(["16.22", "16.23"]);
    const rows = await db.select().from(championRoleStats);
    const ahri = rows.find((row) => row.patch === "16.23" && row.championId === 103);
    expect(ahri).toMatchObject({
      region: "br1",
      role: "MIDDLE",
      games: 3,
      wins: 2,
      winRate: "0.6667",
      pickRate: "0.7500",
    });
    expect(Number(ahri?.wilsonLower)).toBeGreaterThan(0);

    const zed = rows.find((row) => row.patch === "16.23" && row.championId === 238);
    expect(zed?.games).toBe(1);
    expect(zed?.wilsonLower).toBeNull();
  });

  it("não mistura as partidas de outra região nem de outro patch", async () => {
    const db = await seededDatabase();

    await aggregateRegion(db, "br1", 2, ITEMS);

    const rows = await db.select().from(championRoleStats);
    expect(rows.filter((row) => row.patch === "16.23" && row.championId === 103)).toHaveLength(1);
    const ahri22 = rows.find((row) => row.patch === "16.22" && row.championId === 103);
    expect(ahri22?.games).toBe(1);
    expect(ahri22?.wilsonLower).toBeNull();
  });

  it("é idempotente: reexecutar não duplica nem altera as linhas", async () => {
    const db = await seededDatabase();

    await aggregateRegion(db, "br1", 2, ITEMS);
    const first = await db.select().from(championRoleStats);
    await aggregateRegion(db, "br1", 2, ITEMS);
    const second = await db.select().from(championRoleStats);

    expect(second).toHaveLength(first.length);
    expect(second.map((row) => [row.patch, row.championId, row.games, row.winRate]).sort()).toEqual(
      first.map((row) => [row.patch, row.championId, row.games, row.winRate]).sort(),
    );
  });

  it("não cria nem apaga linhas quando a região não tem partidas", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    const before = await db.select().from(championRoleStats);
    expect(before.length).toBeGreaterThan(0);

    const result = await aggregateRegion(db, "euw1", 2, ITEMS);

    expect(result.patches).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(await db.select().from(championRoleStats)).toHaveLength(before.length);
  });

  it("na segunda rodada sem partida nova não chama nenhum replace e lista os patches pulados", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    replaceCalls.role = 0;
    replaceCalls.build = 0;

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(replaceCalls.role).toBe(0);
    expect(replaceCalls.build).toBe(0);
    expect(result.patches).toEqual([]);
    expect([...result.skipped].sort()).toEqual(["16.22", "16.23"]);
  });

  it("partida nova só recalcula o patch dela", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    await saveMatch(db, matchRow("BR1_5", "16.23"), [
      participant("BR1_5", "p7", 103, "MIDDLE", true, "16.23"),
    ]);
    replaceCalls.role = 0;
    replaceCalls.build = 0;

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(result.patches.map((item) => item.patch)).toEqual(["16.23"]);
    expect(result.skipped).toEqual(["16.22"]);
    expect(replaceCalls.role).toBe(1);
    expect(replaceCalls.build).toBe(1);
    const ahri = (await db.select().from(championRoleStats)).find(
      (row) => row.patch === "16.23" && row.championId === 103,
    );
    expect(ahri?.games).toBe(4);
  });

  it("mudança da amostra mínima recalcula mesmo sem partida nova", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    replaceCalls.role = 0;

    const result = await aggregateRegion(db, "br1", 4, ITEMS);

    expect(result.skipped).toEqual([]);
    expect(result.patches.map((item) => item.patch).sort()).toEqual(["16.22", "16.23"]);
    expect(replaceCalls.role).toBe(2);
    const ahri = (await db.select().from(championRoleStats)).find(
      (row) => row.patch === "16.23" && row.championId === 103,
    );
    expect(ahri?.wilsonLower).toBeNull();
  });

  it("mudança da versão da agregação recalcula mesmo sem partida nova", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    const stored = await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23");
    expect(stored).toMatch(/^v1\|2\|/);
    if (stored === null) throw new Error("marco da agregação ausente");
    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23", stored.replace(/^v1\|/, "v0|"));
    replaceCalls.role = 0;

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(result.patches.map((item) => item.patch)).toEqual(["16.23"]);
    expect(result.skipped).toEqual(["16.22"]);
    expect(replaceCalls.role).toBe(1);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toMatch(/^v1\|2\|/);
  });

  it("depois do backfill de habilidades a agregação recalcula o patch", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    await clearAggregateCursors(db, "br1");
    replaceCalls.role = 0;

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(result.skipped).toEqual([]);
    expect(result.patches.map((item) => item.patch).sort()).toEqual(["16.22", "16.23"]);
    expect(replaceCalls.role).toBe(2);
  });

  it("partida gravada entre a leitura do marco e a contagem não se perde", async () => {
    const db = await seededDatabase();
    let inserted = false;

    const first = await aggregateRegion(db, "br1", 2, ITEMS, {
      beforeCount: async (patch) => {
        if (patch !== "16.23" || inserted) return;
        inserted = true;
        await saveMatch(db, matchRow("BR1_RACE", "16.23"), [
          participant("BR1_RACE", "p-race", 103, "MIDDLE", true, "16.23"),
        ]);
      },
    });

    expect(first.patches.map((item) => item.patch).sort()).toEqual(["16.22", "16.23"]);
    const markAfterRace = await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23");
    // O marco guarda a impressão lida antes da partida nova: 3 partidas no 16.23, não 4.
    expect(markAfterRace).toMatch(/^v1\|2\|3\|/);

    const second = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(second.skipped).toEqual(["16.22"]);
    expect(second.patches.map((item) => item.patch)).toEqual(["16.23"]);
    const ahri = (await db.select().from(championRoleStats)).find(
      (row) => row.patch === "16.23" && row.championId === 103,
    );
    expect(ahri?.games).toBe(4);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toMatch(/^v1\|2\|4\|/);
  });
});

describe("aggregateRegion: builds", () => {
  it("grava as builds de cada patch quando os itens do Data Dragon chegam", async () => {
    const db = await seededDatabase();

    const result = await aggregateRegion(db, "br1", 2, ITEMS);

    const options = await db.select().from(championBuildOptions);
    const ahri = (kind: string) =>
      options.find((row) => row.patch === "16.23" && row.championId === 103 && row.kind === kind);
    const build = [8112, 3078, 6333];
    expect(ahri("build")).toMatchObject({ role: "MIDDLE", build, ids: build, games: 3, wins: 2 });
    expect(ahri("spells")).toMatchObject({ build, ids: [4, 14], games: 3, wins: 2 });
    expect(ahri("boots")).toMatchObject({ build, ids: [3047], games: 3, wins: 2 });
    expect(ahri("skill_max")).toMatchObject({ build: [], ids: [1, 3, 2], games: 3, wins: 2 });
    expect(ahri("skill_order")).toMatchObject({ build: [], games: 3, wins: 2 });
    expect(result.patches.every((item) => item.buildOptions !== null)).toBe(true);
  });

  it("mantém as builds anteriores quando o Data Dragon não responde", async () => {
    const db = await seededDatabase();
    await aggregateRegion(db, "br1", 2, ITEMS);
    const before = await db.select().from(championBuildOptions);
    expect(before.length).toBeGreaterThan(0);
    // Sem isto o marco igual pularia o patch e o teste não exercitaria a falha do Data Dragon.
    await clearAggregateCursors(db, "br1");

    const result = await aggregateRegion(db, "br1", 2, async () => null);

    expect(await db.select().from(championBuildOptions)).toHaveLength(before.length);
    expect(result.patches.every((item) => item.buildOptions === null)).toBe(true);
  });

  it("não grava o marco quando o Data Dragon falha, e a rodada seguinte tenta de novo", async () => {
    const db = await seededDatabase();

    const down = await aggregateRegion(db, "br1", 2, async () => null);

    expect(down.patches.every((item) => item.buildOptions === null)).toBe(true);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toBeNull();
    expect(await db.select().from(championBuildOptions)).toHaveLength(0);

    const retry = await aggregateRegion(db, "br1", 2, ITEMS);

    expect(retry.skipped).toEqual([]);
    expect(retry.patches.every((item) => item.buildOptions !== null)).toBe(true);
    expect((await db.select().from(championBuildOptions)).length).toBeGreaterThan(0);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toMatch(/^v1\|2\|/);
  });
});
