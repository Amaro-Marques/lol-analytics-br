/**
 * Atualizar: a contagem vem antes da reserva, e a recusa não gasta o intervalo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, counts } = vi.hoisted(() => ({
  store: new Map<string, { value: string; expiresAtMs: number }>(),
  counts: new Map<string, number>(),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-e2e-visitor": "203.0.113.40" }),
}));
vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn, refresh: vi.fn() }));
vi.mock("ioredis", () => ({
  Redis: class {
    status = "ready";
    once() {}
    on() {}
    off() {}
    async get(key: string) {
      return live(key)?.value ?? null;
    }
    async set(key: string, value: string, _ex: "EX", seconds: number, nx?: "NX") {
      if (nx === "NX" && live(key) !== undefined) return null;
      store.set(key, { value, expiresAtMs: Date.now() + seconds * 1000 });
      return "OK";
    }
    async pttl(key: string) {
      const entry = live(key);
      return entry === undefined ? -2 : entry.expiresAtMs - Date.now();
    }
    async eval(_script: string, _n: number, key: string, limit: string) {
      if (!key.startsWith("visitor-cap:")) throw new Error("limiter eval mock");
      const current = counts.get(key) ?? 0;
      if (current >= Number(limit)) return [0, 60_000];
      counts.set(key, current + 1);
      return [1, 60_000];
    }
  },
}));

function live(key: string) {
  const entry = store.get(key);
  return entry !== undefined && entry.expiresAtMs > Date.now() ? entry : undefined;
}

const riot = vi.hoisted(() => ({
  getAccountByRiotId: vi.fn(),
  getSummonerByPuuid: vi.fn(),
  getLeagueEntriesByPuuid: vi.fn(),
  getMatchIds: vi.fn(),
  getMatch: vi.fn(),
}));

vi.mock("./riot", () => ({
  getVisitRiotClient: () => {
    throw new Error("a atualização usa o cliente próprio");
  },
  getRefreshRiotClient: () => riot,
  getLiveRiotClient: () => {
    throw new Error("a atualização usa o cliente próprio");
  },
  getLiveBulkRiotClient: () => {
    throw new Error("a atualização usa o cliente próprio");
  },
}));

describe("teto da atualização", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("E2E", "1");
    store.clear();
    counts.clear();
    for (const fn of Object.values(riot)) fn.mockReset();
    riot.getAccountByRiotId.mockResolvedValue({ puuid: "me", gameName: "Fulano", tagLine: "BR1" });
    riot.getSummonerByPuuid.mockResolvedValue({ summonerLevel: 100, profileIconId: 1 });
    riot.getLeagueEntriesByPuuid.mockResolvedValue([]);
    riot.getMatchIds.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("a recusa do teto não reserva o intervalo do jogador", async () => {
    const { visitorId } = await import("./visitor");
    const { refreshProfile } = await import("./profile-refresh");
    const { VisitorLimitError } = await import("./visitor-cap");
    const id = visitorId("203.0.113.40", "RGAPI-test-key");
    counts.set(`visitor-cap:v1:refresh:${id}`, 5);

    const outcome = await refreshProfile("br1", "Fulano", "BR1");

    expect(outcome.status).toBe("failed");
    expect(outcome.status === "failed" && outcome.error).toBeInstanceOf(VisitorLimitError);
    expect(store.has("profile-refresh:v1:br1:fulano#br1")).toBe(false);
    expect(riot.getAccountByRiotId).not.toHaveBeenCalled();
  });
});
