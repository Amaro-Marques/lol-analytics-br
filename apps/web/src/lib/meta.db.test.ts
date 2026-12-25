import { type MatchInsert, type ParticipantInsert, saveMatch } from "@lol/db/ingestion";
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

/** Partida com dois campeões por posição, um em cada time, sempre os mesmos. */
function match(matchId: string, patch: string): [MatchInsert, ParticipantInsert[]] {
  const participants = [100, 200].flatMap((teamId) =>
    ROLES.map((role, index) => ({
      matchId,
      region: "br1",
      patch,
      puuid: `${matchId}-${teamId}-${role}`,
      teamId,
      championId: teamId + index,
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

// Lido na carga do módulo: o Vitest zera as chamadas dos mocks antes de cada teste.
const cacheKeys = vi.mocked(unstable_cache).mock.calls.map((call) => call[1]);

describe("patchInUse", () => {
  it("fica no 16.24, com 150 partidas, quando o 16.25 tem só uma", async () => {
    const db = await createTestDatabase();
    mocks.db = db;
    for (let index = 0; index < 150; index += 1) {
      await saveMatch(db, ...match(`BR1_${index}`, "16.24"));
    }
    await saveMatch(db, ...match("BR1_NOVA", "16.25"));
    await aggregateRegion(db, "br1", MIN_SAMPLE_GAMES, async () => null);

    expect(await patchInUse("br1")).toEqual({ patch: "16.24", pending: "16.25" });
    expect(await patchInUse("kr")).toBeNull();
  });

  it("usa uma chave de cache nova, que o valor antigo não alcança", () => {
    expect(cacheKeys).toContainEqual(["meta", "patch-in-use", "v1"]);
  });
});
