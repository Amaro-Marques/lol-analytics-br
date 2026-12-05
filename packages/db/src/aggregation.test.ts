import { describe, expect, it } from "vitest";
import { countChampionRoles, listPatches, replaceChampionRoleStats } from "./aggregation";
import { type MatchInsert, type ParticipantInsert, saveMatch } from "./ingestion";
import { championRoleStats } from "./schema";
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
