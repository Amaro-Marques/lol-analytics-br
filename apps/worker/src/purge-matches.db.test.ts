import {
  championBuildOptions,
  championRoleStats,
  matchParticipants,
  matches,
} from "@lol/db/schema";
import {
  AGGREGATE_KIND,
  getIngestionCursor,
  listPatchMatchSummaries,
  type MatchInsert,
  type ParticipantInsert,
  PURGED_AGGREGATE_CURSOR,
  saveMatch,
  setIngestionCursor,
} from "@lol/db/ingestion";
import { createTestDatabase } from "@lol/db/testing";
import { describe, expect, it } from "vitest";
import { aggregateRegion } from "./aggregation/aggregate";
import { DEFAULT_INGEST_CONFIG } from "./config";
import { handleMatch } from "./ingestion/handlers";
import { buildMatch } from "./ingestion/test-fixtures";
import { applyPurge, planPurge, simulatePurge } from "./purge-matches";
import type { HandlerDeps } from "./ingestion/handlers";

const ITEMS = async () => ({ completed: [3078, 6333], boots: [3047] });
const MIN_SAMPLE = 2;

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
  patch: string,
  region = "br1",
): ParticipantInsert {
  return {
    matchId,
    region,
    patch,
    puuid,
    teamId: 100,
    championId: 103,
    role: "MIDDLE",
    spells: [4, 14],
    runes: ELECTROCUTE_PAGE,
    items: [3078, 3047, 6333, 0, 0, 0, 3340],
    skillOrder: "QEWQQRQEQEREEWWRWW",
    win: true,
  };
}

async function seedFourPatches() {
  const db = await createTestDatabase();
  const patches = ["16.8", "16.9", "16.10", "16.11"];
  let n = 0;
  for (const patch of patches) {
    for (let i = 0; i < 2; i += 1) {
      n += 1;
      const matchId = `BR1_${n}`;
      await saveMatch(db, matchRow(matchId, patch), [
        participant(matchId, `p${n}a`, patch),
        participant(matchId, `p${n}b`, patch),
      ]);
    }
  }
  await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);
  return db;
}

async function snapshotStats(db: Awaited<ReturnType<typeof createTestDatabase>>) {
  const roles = await db.select().from(championRoleStats);
  const builds = await db.select().from(championBuildOptions);
  return {
    roles: roles.map((row) => JSON.stringify(row)).toSorted(),
    builds: builds.map((row) => JSON.stringify(row)).toSorted(),
  };
}

describe("purge de partidas brutas", () => {
  it("com 4 patches, limpa os 2 antigos e deixa as estatísticas iguais", async () => {
    const db = await seedFourPatches();
    const before = await snapshotStats(db);
    const plan = await simulatePurge(db, ["br1"], MIN_SAMPLE);
    expect(plan.deleteMatches).toBe(4);
    expect(plan.patches.filter((item) => item.keep).map((item) => item.patch)).toEqual([
      "16.11",
      "16.10",
    ]);
    const summaries = await listPatchMatchSummaries(db, "br1");
    const oldest = summaries.find((item) => item.patch === "16.8");
    expect(oldest?.firstStartedAt).toBeInstanceOf(Date);
    expect(oldest?.lastStartedAt).toBeInstanceOf(Date);
    expect(oldest?.firstStartedAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(oldest?.lastStartedAt?.toISOString()).toBe("2026-12-01T00:00:00.000Z");

    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);

    const remaining = await db.select().from(matches);
    expect(remaining.map((row) => row.patch).toSorted()).toEqual([
      "16.10",
      "16.10",
      "16.11",
      "16.11",
    ]);
    expect(await snapshotStats(db)).toEqual(before);

    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);
    expect(await snapshotStats(db)).toEqual(before);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.8")).toBe(
      PURGED_AGGREGATE_CURSOR,
    );
  });

  it("partida tardia de patch limpo não entra e não pede a timeline", async () => {
    const db = await seedFourPatches();
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    const before = await snapshotStats(db);

    let timelines = 0;
    const deps: HandlerDeps = {
      db,
      riot: {
        getLeagueEntries: async () => [],
        getApexLeague: async () => {
          throw new Error("não esperado");
        },
        getMatchIds: async () => [],
        getMatch: async () => buildMatch({ matchId: "BR1_LATE", gameVersion: "16.8.1" }),
        getMatchTimeline: async () => {
          timelines += 1;
          throw new Error("timeline não deveria ser pedida");
        },
      },
      enqueue: async () => undefined,
      enqueueMany: async () => undefined,
      config: DEFAULT_INGEST_CONFIG,
      minTier: "DIAMOND",
      now: () => new Date(),
      itemGroups: ITEMS,
      regions: new Set(["br1"]),
      log: { warn: () => undefined },
    };
    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_LATE", depth: 0 });
    expect(result).toEqual({ status: "skipped", reason: "purged-patch" });
    expect(timelines).toBe(0);
    expect(await db.select().from(matches)).toHaveLength(4);
    expect(await snapshotStats(db)).toEqual(before);
  });

  it("simulação não altera nenhuma tabela", async () => {
    const db = await seedFourPatches();
    const beforeMatches = await db.select().from(matches);
    const beforeParticipants = await db.select().from(matchParticipants);
    const before = await snapshotStats(db);
    await simulatePurge(db, ["br1"], MIN_SAMPLE);
    expect(await db.select().from(matches)).toEqual(beforeMatches);
    expect(await db.select().from(matchParticipants)).toEqual(beforeParticipants);
    expect(await snapshotStats(db)).toEqual(before);
  });

  it("--expect-matches errado não apaga", async () => {
    const db = await seedFourPatches();
    await expect(applyPurge(db, ["br1"], MIN_SAMPLE, 99)).rejects.toThrow(/Nada foi apagado/);
    expect(await db.select().from(matches)).toHaveLength(8);
  });

  it("interrupção entre lotes e nova rodada termina a limpeza", async () => {
    const db = await createTestDatabase();
    for (let i = 0; i < 3; i += 1) {
      const matchId = `BR1_OLD_${i}`;
      await saveMatch(db, matchRow(matchId, "16.8"), [participant(matchId, `old${i}`, "16.8")]);
    }
    await saveMatch(db, matchRow("BR1_NEW_1", "16.10"), [participant("BR1_NEW_1", "n1", "16.10")]);
    await saveMatch(db, matchRow("BR1_NEW_2", "16.11"), [participant("BR1_NEW_2", "n2", "16.11")]);
    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);

    let batches = 0;
    await expect(
      applyPurge(
        db,
        ["br1"],
        MIN_SAMPLE,
        3,
        {
          afterBatch: async () => {
            batches += 1;
            throw new Error("interrompeu");
          },
        },
        2,
      ),
    ).rejects.toThrow(/interrompeu/);
    expect(batches).toBe(1);
    expect((await db.select().from(matches)).filter((row) => row.patch === "16.8")).toHaveLength(1);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.8")).toBe(
      PURGED_AGGREGATE_CURSOR,
    );

    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    const leftover = (await db.select().from(matches)).filter((row) => row.patch === "16.8");
    expect(leftover).toHaveLength(0);
  });

  it("marco vencido impede a limpeza", async () => {
    const db = await seedFourPatches();
    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.8", "v1|2|0|stale");
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    const stale = plan.patches.find((item) => item.patch === "16.8");
    expect(stale?.markCurrent).toBe(false);
    expect(stale?.reason).toMatch(/vencido/);
    const result = await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    expect(result.notCleaned).toEqual([
      {
        region: "br1",
        patch: "16.8",
        matches: 2,
        reason: "marco de agregação vencido ou ausente",
      },
    ]);
    expect(result.skipped).toEqual([]);
    const old = (await db.select().from(matches)).filter((row) => row.patch === "16.8");
    expect(old).toHaveLength(2);
  });

  it("16.9, 16.10 e 16.11 mantêm os dois últimos", async () => {
    const db = await createTestDatabase();
    for (const patch of ["16.9", "16.10", "16.11"]) {
      await saveMatch(db, matchRow(`BR1_${patch}`, patch), [
        participant(`BR1_${patch}`, `p${patch}`, patch),
        participant(`BR1_${patch}`, `q${patch}`, patch),
      ]);
    }
    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    expect(plan.patches.filter((item) => item.keep).map((item) => item.patch)).toEqual([
      "16.11",
      "16.10",
    ]);
    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    const remaining = (await db.select().from(matches)).map((row) => row.patch).toSorted();
    expect(remaining).toEqual(["16.10", "16.11"]);
  });

  it("regiões independentes", async () => {
    const db = await seedFourPatches();
    await saveMatch(db, matchRow("KR1_1", "16.8", "kr"), [
      participant("KR1_1", "k1", "16.8", "kr"),
      participant("KR1_1", "k2", "16.8", "kr"),
    ]);
    await saveMatch(db, matchRow("KR1_2", "16.9", "kr"), [
      participant("KR1_2", "k3", "16.9", "kr"),
      participant("KR1_2", "k4", "16.9", "kr"),
    ]);
    await aggregateRegion(db, "kr", MIN_SAMPLE, ITEMS);
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    const kr = (await db.select().from(matches)).filter((row) => row.region === "kr");
    expect(kr).toHaveLength(2);
  });

  it("partida nova no 16.8 durante a limpeza do 16.9 impede apagar o 16.8", async () => {
    const db = await seedFourPatches();
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    const result = await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches, {
      afterBatch: async (_region, patch) => {
        if (patch !== "16.9") return;
        await saveMatch(db, matchRow("BR1_LATE_168", "16.8"), [
          participant("BR1_LATE_168", "lateA", "16.8"),
          participant("BR1_LATE_168", "lateB", "16.8"),
        ]);
      },
    });

    expect(result.skipped).toEqual([
      { region: "br1", patch: "16.8", reason: "marco de agregação vencido ou ausente" },
    ]);
    expect(result.deletedMatches).toBe(2);
    const remaining = (await db.select().from(matches)).map((row) => row.patch).toSorted();
    expect(remaining).toEqual(["16.10", "16.10", "16.11", "16.11", "16.8", "16.8", "16.8"]);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.8")).not.toBe(
      PURGED_AGGREGATE_CURSOR,
    );

    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);
    const stats = await db.select().from(championRoleStats);
    const row = stats.find((item) => item.patch === "16.8" && item.championId === 103);
    expect(row?.games).toBe(6);
  });

  it("agregação não substitui o marco purged gravado no meio da contagem", async () => {
    const db = await seedFourPatches();
    await saveMatch(db, matchRow("BR1_EXTRA", "16.11"), [
      participant("BR1_EXTRA", "extraA", "16.11"),
      participant("BR1_EXTRA", "extraB", "16.11"),
    ]);

    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS, {
      beforeCount: async (patch) => {
        if (patch === "16.11") {
          await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.11", PURGED_AGGREGATE_CURSOR);
        }
      },
    });

    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.11")).toBe(
      PURGED_AGGREGATE_CURSOR,
    );
  });

  it("sobra de patch purged não muda as estatísticas na agregação", async () => {
    const db = await seedFourPatches();
    const plan = await planPurge(db, ["br1"], MIN_SAMPLE);
    await applyPurge(db, ["br1"], MIN_SAMPLE, plan.deleteMatches);
    await saveMatch(db, matchRow("BR1_LEFT", "16.8"), [
      participant("BR1_LEFT", "leftA", "16.8"),
      participant("BR1_LEFT", "leftB", "16.8"),
    ]);
    const before = await snapshotStats(db);
    await aggregateRegion(db, "br1", MIN_SAMPLE, ITEMS);
    expect(await snapshotStats(db)).toEqual(before);
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.8")).toBe(
      PURGED_AGGREGATE_CURSOR,
    );
  });

  it("duas regiões no mesmo plano mantêm cada uma os seus 2 patches mais novos", async () => {
    const db = await seedFourPatches();
    for (const patch of ["16.6", "16.7", "16.8", "16.9"]) {
      await saveMatch(db, matchRow(`KR1_${patch}`, patch, "kr"), [
        participant(`KR1_${patch}`, `k${patch}a`, patch, "kr"),
        participant(`KR1_${patch}`, `k${patch}b`, patch, "kr"),
      ]);
    }
    await aggregateRegion(db, "kr", MIN_SAMPLE, ITEMS);

    const plan = await planPurge(db, ["br1", "kr"], MIN_SAMPLE);
    expect(
      plan.patches.filter((item) => item.region === "br1" && item.keep).map((item) => item.patch),
    ).toEqual(["16.11", "16.10"]);
    expect(
      plan.patches.filter((item) => item.region === "kr" && item.keep).map((item) => item.patch),
    ).toEqual(["16.9", "16.8"]);

    await applyPurge(db, ["br1", "kr"], MIN_SAMPLE, plan.deleteMatches);
    const remaining = (await db.select().from(matches))
      .map((row) => `${row.region}:${row.patch}`)
      .toSorted();
    expect(remaining).toEqual([
      "br1:16.10",
      "br1:16.10",
      "br1:16.11",
      "br1:16.11",
      "kr:16.8",
      "kr:16.9",
    ]);
  });
});
