/**
 * Teto por visitante na visita ao perfil. Redis em memória com EVAL do contador.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, counts, riotCalls } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  counts: new Map<string, number>(),
  riotCalls: { n: 0 },
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-e2e-visitor": "203.0.113.10" }),
}));
vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
vi.mock("ioredis", () => ({
  Redis: class {
    status = "ready";
    once() {}
    on() {}
    off() {}
    async get(key: string) {
      return store.get(key) ?? null;
    }
    async set(key: string, value: string) {
      store.set(key, value);
      return "OK";
    }
    async eval(_script: string, _n: number, key: string, limit: string) {
      // O limiter da Riot também chama eval; sem o script dele, o site cai no limite local.
      if (!key.startsWith("visitor-cap:")) throw new Error("limiter eval mock");
      const current = counts.get(key) ?? 0;
      if (current >= Number(limit)) return [0, 60_000];
      counts.set(key, current + 1);
      return [1, 60_000];
    }
  },
}));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const fetchMock = vi.fn(async (url: string): Promise<Response> => {
  riotCalls.n += 1;
  const path = new URL(url).pathname;
  if (path.includes("by-riot-id")) {
    const name = decodeURIComponent(path.split("/").at(-2) ?? "");
    if (name.toLowerCase() === "ninguem") return json({}, 404);
    const puuid = name.toLowerCase() === "semnivel" ? "sem-nivel" : "me";
    return json({ puuid, gameName: name, tagLine: "BR1" });
  }
  if (path.includes("summoner")) {
    if (path.includes("sem-nivel")) return json({}, 404);
    return json({ puuid: "me", profileIconId: 1, revisionDate: 1, summonerLevel: 100 });
  }
  if (path.includes("league")) return json([]);
  if (path.endsWith("/ids")) return json([]);
  return json({});
});

describe("teto da visita ao perfil", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("E2E", "1");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
    store.clear();
    counts.clear();
    riotCalls.n = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("a quinta busca nova é recusada sem chamar a Riot", async () => {
    const { loadProfile } = await import("./profile");
    const { VisitorLimitError } = await import("./visitor-cap");
    for (const name of ["Umxx", "Dois", "Tres", "Quatr"]) {
      await loadProfile("br1", name, "BR1");
    }
    const before = riotCalls.n;
    await expect(loadProfile("br1", "Cinco", "BR1")).rejects.toBeInstanceOf(VisitorLimitError);
    expect(riotCalls.n).toBe(before);
  });

  it("perfil em cache abre mesmo com o teto estourado", async () => {
    const { loadProfile } = await import("./profile");
    await loadProfile("br1", "Umxx", "BR1");
    for (const name of ["Dois", "Tres", "Quatr"]) await loadProfile("br1", name, "BR1");
    await expect(loadProfile("br1", "Umxx", "BR1")).resolves.toMatchObject({ level: 100 });
  });

  it("conta inexistente duas vezes gera uma chamada à Riot", async () => {
    const { loadProfile } = await import("./profile");
    const { RiotApiError } = await import("@lol/riot/errors");
    await expect(loadProfile("br1", "Ninguem", "BR1")).rejects.toBeInstanceOf(RiotApiError);
    const afterFirst = riotCalls.n;
    await expect(loadProfile("br1", "Ninguem", "BR1")).rejects.toMatchObject({ status: 404 });
    expect(riotCalls.n).toBe(afterFirst);
  });

  it("404 da SUMMONER-V4 não grava conta inexistente", async () => {
    const { loadProfile } = await import("./profile");
    await expect(loadProfile("br1", "SemNivel", "BR1")).rejects.toMatchObject({ status: 404 });
    expect([...store.keys()].some((key) => key.startsWith("profile-missing:"))).toBe(false);
    const afterFirst = riotCalls.n;
    await expect(loadProfile("br1", "SemNivel", "BR1")).rejects.toMatchObject({ status: 404 });
    expect(riotCalls.n).toBeGreaterThan(afterFirst);
  });

  it("nome proibido não chama a Riot", async () => {
    const { parseRiotId } = await import("./profile");
    expect(parseRiotId("No/me", "BR1")).toBeNull();
    expect(riotCalls.n).toBe(0);
  });
});
