/**
 * Com a cota falsa já ocupada, o perfil responde em até 8 s: dados ou aviso de ocupado.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store } = vi.hoisted(() => ({ store: new Map<string, string>() }));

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
  },
}));
vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function match(): Response {
  return json({
    metadata: { matchId: "BR1_1", dataVersion: "2", participants: ["me"] },
    info: {
      gameCreation: 1,
      gameDuration: 1800,
      gameId: 1,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameVersion: "16.23.1",
      mapId: 11,
      platformId: "BR1",
      queueId: 420,
      participants: [],
      teams: [],
    },
  });
}

let occupy = false;

const fetchMock = vi.fn(async (url: string): Promise<Response> => {
  if (occupy) {
    return json({}, 429, { "Retry-After": "120", "X-Rate-Limit-Type": "application" });
  }
  const path = new URL(url).pathname;
  if (path.includes("by-riot-id")) return json({ puuid: "me", gameName: "Fulano", tagLine: "BR1" });
  if (path.includes("summoner")) {
    return json({ puuid: "me", profileIconId: 1, revisionDate: 1, summonerLevel: 100 });
  }
  if (path.includes("league")) return json([]);
  if (path.endsWith("/ids")) return json(["BR1_1"]);
  return match();
});

async function after<T>(promise: Promise<T>, ms: number): Promise<T | "pendente" | Error> {
  let outcome: T | "pendente" | Error = "pendente";
  promise.then(
    (value) => (outcome = value),
    (error: Error) => (outcome = error),
  );
  await vi.advanceTimersByTimeAsync(ms);
  return outcome;
}

describe("prazo total do perfil com cota ocupada", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
    store.clear();
    occupy = false;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("com a cota livre, o mock devolve o perfil em até 8 s", async () => {
    const { loadProfile } = await import("./profile");
    const outcome = await after(loadProfile("br1", "Fulano", "BR1"), 8_000);
    expect(outcome).toMatchObject({ level: 100 });
  });

  it("com a cota ocupada, responde em até 8 s com ocupado e não grava a falha", async () => {
    const { loadProfile } = await import("./profile");
    const { RiotBusyError } = await import("@lol/riot/errors");
    occupy = true;
    await after(loadProfile("br1", "Outro", "BR1"), 8_000);
    occupy = true;
    fetchMock.mockClear();

    const visit = loadProfile("br1", "Fulano", "BR1");
    expect(await after(visit, 7_999)).toBe("pendente");
    const outcome = await after(visit, 1);
    expect(outcome).toBeInstanceOf(RiotBusyError);
    expect(store.has("profile:v4:br1:fulano#br1")).toBe(false);
  });
});
