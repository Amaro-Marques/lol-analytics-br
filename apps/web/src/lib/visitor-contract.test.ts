/**
 * Contrato do teto: dois visitantes na mesma busca, e o ao vivo com conta em cache ou fora.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { store, counts, visitor, riotCalls } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  counts: new Map<string, number>(),
  visitor: { ip: "203.0.113.10", alternate: false, reads: 0 },
  riotCalls: { account: 0 },
}));

vi.mock("next/headers", () => ({
  headers: async () => {
    visitor.reads += 1;
    const ip = visitor.alternate && visitor.reads % 2 === 0 ? "203.0.113.11" : visitor.ip;
    return new Headers({ "x-e2e-visitor": ip });
  },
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
  const path = new URL(url).pathname;
  if (path.includes("by-riot-id")) {
    riotCalls.account += 1;
    const name = decodeURIComponent(path.split("/").at(-2) ?? "");
    return json({ puuid: `puuid-${name.toLowerCase()}`, gameName: name, tagLine: "BR1" });
  }
  if (path.includes("summoner")) {
    return json({ puuid: "me", profileIconId: 1, revisionDate: 1, summonerLevel: 100 });
  }
  if (path.includes("league")) return json([]);
  if (path.endsWith("/ids")) return json([]);
  if (path.includes("/spectator/")) return json({}, 404);
  return json({ path }, 500);
});

describe("contrato do teto por visitante", () => {
  // A primeira carga transforma o grafo de `live-game` e leva segundos com a máquina ocupada.
  // Aqui ela fica fora do tempo dos testes; `resetModules` só reavalia o que já está transformado.
  beforeAll(async () => {
    await Promise.all([import("./profile"), import("./live-game")]);
  }, 30_000);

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
    riotCalls.account = 0;
    visitor.ip = "203.0.113.10";
    visitor.alternate = false;
    visitor.reads = 0;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("dois visitantes com a mesma busca ao mesmo tempo recebem o perfil", async () => {
    const { loadProfile } = await import("./profile");
    visitor.alternate = true;
    const [a, b] = await Promise.all([
      loadProfile("br1", "Juntos", "BR1"),
      loadProfile("br1", "Juntos", "BR1"),
    ]);
    expect(a).toMatchObject({ level: 100 });
    expect(b).toMatchObject({ level: 100 });
    expect(riotCalls.account).toBe(1);

    visitor.alternate = false;
    visitor.ip = "203.0.113.10";
    const { VisitorLimitError } = await import("./visitor-cap");
    let refused = false;
    for (const name of ["Umxx", "Dois", "Tres", "Quatr", "Cinco"]) {
      try {
        await loadProfile("br1", name, "BR1");
      } catch (error) {
        expect(error).toBeInstanceOf(VisitorLimitError);
        refused = true;
        break;
      }
    }
    expect(refused).toBe(true);

    visitor.ip = "203.0.113.11";
    await expect(loadProfile("br1", "Outro", "BR1")).resolves.toMatchObject({ level: 100 });
  });

  it("ao vivo conta com a conta fora do cache e de novo se só a partida falta", async () => {
    const { resolveAccount } = await import("./live-game");
    const { visitorId } = await import("./visitor");
    const id = visitorId("203.0.113.10", "RGAPI-test-key");

    const account = await resolveAccount("br1", "AoVivo", "BR1");
    expect(counts.get(`visitor-cap:v1:live:${id}`)).toBe(1);
    store.set(`live-game:v2:br1:${account.puuid}`, "null");

    await resolveAccount("br1", "AoVivo", "BR1");
    expect(counts.get(`visitor-cap:v1:live:${id}`)).toBe(1);

    store.delete(`live-game:v2:br1:${account.puuid}`);
    await resolveAccount("br1", "AoVivo", "BR1");
    expect(counts.get(`visitor-cap:v1:live:${id}`)).toBe(2);
  });
});
