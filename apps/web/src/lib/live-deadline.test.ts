/**
 * Prazos do ao vivo: 8 s na conta e na partida ativa; 30 s nos detalhes, sem gravar a falha.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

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
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
}));

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

let occupy = false;

const fetchMock = vi.fn(async (url: string): Promise<Response> => {
  if (occupy) {
    return json({}, 429, { "Retry-After": "120", "X-Rate-Limit-Type": "application" });
  }
  const path = new URL(url).pathname;
  if (path.includes("by-riot-id")) return json({ puuid: "me", gameName: "Fulano", tagLine: "BR1" });
  if (path.includes("active-games")) return json({}, 404);
  if (path.includes("league")) return json([]);
  if (path.endsWith("/ids")) return json([]);
  return json([]);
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

describe("prazos do ao vivo", () => {
  // A primeira carga transforma o grafo de `live-game` e leva segundos com a máquina ocupada.
  // Aqui ela fica fora do tempo dos testes; `resetModules` só reavalia o que já está transformado.
  beforeAll(async () => {
    await Promise.all([import("./live-game"), import("./riot-failure")]);
  }, 30_000);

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

  it("com a cota ocupada, a conta responde em até 8 s com ocupado e não grava", async () => {
    const { resolveAccount } = await import("./live-game");
    const { RiotBusyError } = await import("@lol/riot/errors");
    const { riotFailure } = await import("./riot-failure");
    await resolveAccount("br1", "Outro", "BR1");
    occupy = true;
    store.delete("account:v2:br1:fulano#br1");

    const visit = resolveAccount("br1", "Fulano", "BR1");
    expect(await after(visit, 7_999)).toBe("pendente");
    const outcome = await after(visit, 1);
    expect(outcome).toBeInstanceOf(RiotBusyError);
    expect(riotFailure(outcome).title).toBe("Muitas consultas agora");
    expect(store.has("account:v2:br1:fulano#br1")).toBe(false);
  });

  it("com a cota ocupada, os detalhes respondem em até 30 s e não gravam", async () => {
    const { loadPlayerRanks } = await import("./live-game");
    const { RiotBusyError } = await import("@lol/riot/errors");
    await loadPlayerRanks("br1", "warm");
    occupy = true;
    store.delete("live-ranks:v1:br1:me");

    const visit = loadPlayerRanks("br1", "me");
    expect(await after(visit, 29_999)).toBe("pendente");
    const outcome = await after(visit, 1);
    expect(outcome).toBeInstanceOf(RiotBusyError);
    expect(store.has("live-ranks:v1:br1:me")).toBe(false);
  });
});
