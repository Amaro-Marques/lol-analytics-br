import { type MatchInsert, type ParticipantInsert, saveMatch } from "@lol/db/ingestion";
import { listPatchSamples } from "@lol/db/aggregation";
import { createTestDatabase } from "@lol/db/testing";
import { ROLES } from "@lol/shared/roles";
import { MIN_SAMPLE_GAMES } from "@lol/shared/stats";
import { unstable_cache } from "next/cache";
import { describe, expect, it, vi } from "vitest";
import { aggregateRegion } from "../../../worker/src/aggregation/aggregate";
import { patchInUse } from "./meta";

const mocks = vi.hoisted(() => ({ db: undefined as unknown }));

vi.mock("next/cache", () => ({ unstable_cache: vi.fn((query: unknown) => query) }));
vi.mock("./db", () => ({ getDb: () => mocks.db }));

/**
 * Partida com dois campeões por posição, um em cada time. Com `firstChampion` fixo, os campeões se
 * repetem de uma partida para outra; variando, as partidas se espalham por muitos campeões.
 */
function match(
  matchId: string,
  patch: string,
  firstChampion = 0,
): [MatchInsert, ParticipantInsert[]] {
  const participants = [100, 200].flatMap((teamId) =>
    ROLES.map((role, index) => ({
      matchId,
      region: "br1",
      patch,
      puuid: `${matchId}-${teamId}-${role}`,
      teamId,
      championId: firstChampion + teamId + index,
      role,
      spells: [4, 14],
      runes: {},
      items: [],
      win: teamId === 100,
    })),
  );
  const row = {
    matchId,
    region: "br1",
    queueId: 420,
    patch,
    gameVersion: `${patch}.1`,
    durationSeconds: 1800,
    startedAt: new Date("2026-12-01T00:00:00Z"),
    winnerTeamId: 100,
  };
  return [row, participants];
}

/** 150 partidas no 16.24 e 1 no 16.25, agregadas pelo mesmo código do worker. */
async function seed(championFor: (index: number) => number) {
  const db = await createTestDatabase();
  mocks.db = db;
  for (let index = 0; index < 150; index += 1) {
    await saveMatch(db, ...match(`BR1_${index}`, "16.24", championFor(index)));
  }
  await saveMatch(db, ...match("BR1_NOVA", "16.25"));
  await aggregateRegion(db, "br1", MIN_SAMPLE_GAMES, async () => null);
  return db;
}

/** Campeões com amostra em cada patch, somando as posições. */
async function rankedByPatch(db: Awaited<ReturnType<typeof seed>>) {
  const totals: Record<string, number> = {};
  for (const sample of await listPatchSamples(db, "br1")) {
    totals[sample.patch] = (totals[sample.patch] ?? 0) + sample.ranked;
  }
  return totals;
}

// Lido na carga do módulo: o Vitest zera as chamadas dos mocks antes de cada teste.
const cacheKeys = vi.mocked(unstable_cache).mock.calls.map((call) => call[1]);

describe("patchInUse", () => {
  it("fica no 16.24, com 150 partidas, quando o 16.25 tem só uma", async () => {
    const db = await seed(() => 0);

    expect((await rankedByPatch(db))["16.24"]).toBeGreaterThan(0);
    expect(await patchInUse("br1")).toEqual({ patch: "16.24", pending: "16.25" });
    expect(await patchInUse("kr")).toBeNull();
  });

  it("fica no 16.24 pelos jogos, quando nenhum dos dois patches tem campeão com amostra", async () => {
    // Três grupos de campeões: cada um joga 50 das 150 partidas, abaixo do mínimo de 100.
    const db = await seed((index) => (index % 3) * 1000);

    expect(await rankedByPatch(db)).toEqual({ "16.24": 0, "16.25": 0 });
    expect(await patchInUse("br1")).toEqual({ patch: "16.24", pending: "16.25" });
  });

  it("usa uma chave de cache nova, que o valor antigo não alcança", () => {
    expect(cacheKeys).toContainEqual(["meta", "patch-in-use", "v1"]);
  });
});
