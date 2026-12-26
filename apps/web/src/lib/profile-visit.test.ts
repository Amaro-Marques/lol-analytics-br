/**
 * Visita ao perfil contra o limite da Riot. O cliente e o limiter são os de verdade; só o `fetch`,
 * o Redis e o relógio são falsos.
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

const KEY = "profile:v4:br1:fulano#br1";

/** O que o `fetch` falso devolve nas rotas de partida e, se pedido, em todas. */
let matchReply: () => Response;
let everyReply: (() => Response) | undefined;

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function rateLimited(retryAfterSeconds: number, type: "application" | "method"): Response {
  return json({}, 429, {
    "Retry-After": String(retryAfterSeconds),
    "X-Rate-Limit-Type": type,
  });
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

const fetchMock = vi.fn(async (url: string): Promise<Response> => {
  if (everyReply !== undefined) return everyReply();
  const path = new URL(url).pathname;
  if (path.includes("by-riot-id")) return json({ puuid: "me", gameName: "Fulano", tagLine: "BR1" });
  if (path.includes("summoner")) {
    return json({ puuid: "me", profileIconId: 1, revisionDate: 1, summonerLevel: 100 });
  }
  if (path.includes("league")) return json([]);
  if (path.endsWith("/ids")) return json(["BR1_1"]);
  return matchReply();
});

/** Módulos novos a cada teste: o limiter vive no módulo e guardaria o bloqueio anterior. */
async function load() {
  const { loadProfile } = await import("./profile");
  const { RiotApiError, RiotBusyError } = await import("@lol/riot/errors");
  return { loadProfile, RiotApiError, RiotBusyError };
}

/** Anda o relógio falso e devolve o desfecho, ou "pendente" se a busca ainda espera. */
async function after<T>(promise: Promise<T>, ms: number): Promise<T | "pendente" | Error> {
  let outcome: T | "pendente" | Error = "pendente";
  promise.then(
    (value) => (outcome = value),
    (error: Error) => (outcome = error),
  );
  await vi.advanceTimersByTimeAsync(ms);
  return outcome;
}

describe("visita ao perfil e o limite da Riot", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockClear();
    store.clear();
    matchReply = match;
    everyReply = undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("com o limiter bloqueado por 120 s, desiste em 8 s e volta depois do bloqueio", async () => {
    const { loadProfile, RiotBusyError } = await load();
    everyReply = () => rateLimited(120, "application");
    await after(loadProfile("br1", "Outro", "BR1"), 8_000);
    everyReply = undefined;
    fetchMock.mockClear();

    const visit = loadProfile("br1", "Fulano", "BR1");

    expect(await after(visit, 7_999)).toBe("pendente");
    expect(await after(visit, 1)).toBeInstanceOf(RiotBusyError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.size).toBe(0);

    await vi.advanceTimersByTimeAsync(120_000);
    expect(await after(loadProfile("br1", "Fulano", "BR1"), 0)).toMatchObject({ level: 100 });
  });

  it("429 da Riot numa partida rejeita a visita e não grava no cache", async () => {
    const { loadProfile, RiotApiError, RiotBusyError } = await load();
    matchReply = () => rateLimited(0, "method");

    const outcome = await after(loadProfile("br1", "Fulano", "BR1"), 1_000);

    expect(outcome).toBeInstanceOf(RiotApiError);
    expect(outcome).not.toBeInstanceOf(RiotBusyError);
    expect(outcome).toMatchObject({ status: 429 });
    expect(store.has(KEY)).toBe(false);
  });

  it("fila do limiter vencida numa partida rejeita a visita e não grava no cache", async () => {
    const { loadProfile, RiotBusyError } = await load();
    matchReply = () => rateLimited(120, "method");

    const outcome = await after(loadProfile("br1", "Fulano", "BR1"), 8_000);

    expect(outcome).toBeInstanceOf(RiotBusyError);
    expect(store.has(KEY)).toBe(false);
  });

  it.each([500, 404])("%i numa partida ainda mostra o perfil, contando a falta", async (status) => {
    const { loadProfile } = await load();
    matchReply = () => json({}, status);

    const outcome = await after(loadProfile("br1", "Fulano", "BR1"), 30_000);

    expect(outcome).toMatchObject({ level: 100, recent: [], unavailableMatches: 1 });
    expect(store.has(KEY)).toBe(true);
  });
});
