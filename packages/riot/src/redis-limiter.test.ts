import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RiotBusyError } from "./errors";
import { RIOT_METHOD } from "./limit-scope";
import { RedisRateLimiter, type LimiterStore } from "./redis-limiter";

const SUMMONER = RIOT_METHOD.summonerByPuuid;
const MATCH = RIOT_METHOD.match;

function reply(granted: number, waitMs: number): string {
  return JSON.stringify({ granted, waitMs });
}

describe("limiterNamespace", () => {
  it("usa os 12 primeiros hex do SHA-256 e não devolve a chave", async () => {
    const { limiterKey, limiterNamespace } = await import("./redis-limiter");
    const namespace = limiterNamespace("RGAPI-secret-value");
    expect(namespace).toMatch(/^[0-9a-f]{12}$/);
    expect(namespace).not.toContain("RGAPI");
    expect(limiterNamespace("RGAPI-secret-value")).toBe(namespace);
    expect(limiterNamespace("RGAPI-outra")).not.toBe(namespace);
    expect(limiterKey("ab12cd34ef56", "r:americas")).toBe("riot-limit:v1:ab12cd34ef56:r:americas");
  });
});

describe("RedisRateLimiter fila local", () => {
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("não rejeita ingest na primeira falha depois de 35 s esperando cota", async () => {
    let calls = 0;
    const store: LimiterStore = {
      run: async () => {
        calls += 1;
        if (Date.now() < 35_000) return reply(0, 1_000);
        throw new Error("redis fora");
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });
    const pending = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "ingest",
    });
    let settled: "grant" | "reject" | undefined;
    void pending.then(
      () => {
        settled = "grant";
      },
      () => {
        settled = "reject";
      },
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);
    await vi.advanceTimersByTimeAsync(35_000);
    expect(calls).toBeGreaterThan(1);
    expect(settled).toBeUndefined();

    await vi.advanceTimersByTimeAsync(29_000);
    expect(settled).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2_000);
    await expect(pending).rejects.toBeInstanceOf(RiotBusyError);
  });

  it("não repete a ida ao Redis antes do waitMs devolvido", async () => {
    let calls = 0;
    const store: LimiterStore = {
      run: async () => {
        calls += 1;
        return reply(0, 60_000);
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const pending = Array.from({ length: 20 }, () =>
      limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);

    for (let i = 0; i < 19; i += 1) {
      void limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(calls).toBe(1);
    void pending;
  });

  it("user com maxWaitMs 0 que chega durante a ida é consultado se houver vaga", async () => {
    let release: ((value: string) => void) | undefined;
    let calls = 0;
    const store: LimiterStore = {
      run: async (_script, _keys, args) => {
        calls += 1;
        if (calls === 1) {
          return await new Promise<string>((resolve) => {
            release = resolve;
          });
        }
        const want = Number(args[4] ?? "1");
        return reply(want, 0);
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const first = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
      maxWaitMs: 0,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);

    const second = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
      maxWaitMs: 0,
    });
    release?.(reply(1, 0));
    await first;
    await second;
    expect(calls).toBe(2);
  });

  it("ingest que chega durante ida totalmente atendida não espera 1 s", async () => {
    let release: ((value: string) => void) | undefined;
    let calls = 0;
    const store: LimiterStore = {
      run: async (_script, _keys, args) => {
        calls += 1;
        if (calls === 1) {
          return await new Promise<string>((resolve) => {
            release = resolve;
          });
        }
        const want = Number(args[4] ?? "1");
        return reply(want, 0);
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const first = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "ingest",
    });
    await vi.advanceTimersByTimeAsync(0);
    const second = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "ingest",
    });
    release?.(reply(1, 0));
    await first;
    await second;
    expect(calls).toBe(2);
  });

  it("user que chega durante a ida passa na frente dos ingest já na fila", async () => {
    let release: ((value: string) => void) | undefined;
    const order: string[] = [];
    let calls = 0;
    const store: LimiterStore = {
      run: async (_script, _keys, args) => {
        calls += 1;
        const share = args[3];
        if (calls === 1) {
          return await new Promise<string>((resolve) => {
            release = resolve;
          });
        }
        const want = Number(args[4] ?? "1");
        order.push(share === "1" ? "user" : "ingest");
        return reply(want, 0);
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const ingestA = limiter.acquire({ region: "br1", method: SUMMONER, priority: "ingest" });
    const ingestB = limiter.acquire({ region: "br1", method: MATCH, priority: "ingest" });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);

    const user = limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
    release?.(reply(1, 0));
    await ingestA;
    await user;
    await ingestB;
    expect(order[0]).toBe("user");
  });

  it("user-bulk sem prazo não fica preso depois de rejeitar users com prazo", async () => {
    let calls = 0;
    const store: LimiterStore = {
      run: async (_script, _keys, args) => {
        calls += 1;
        if (Date.now() >= 60_000) {
          const want = Number(args[4] ?? "1");
          return reply(want, 0);
        }
        return reply(0, 60_000 - Date.now());
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const live = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user-bulk",
    });
    const profile = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
      maxWaitMs: 8_000,
    });
    const profileRejected = expect(profile).rejects.toBeInstanceOf(RiotBusyError);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1_000);
    const later = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
      maxWaitMs: 8_000,
    });
    const laterRejected = expect(later).rejects.toBeInstanceOf(RiotBusyError);

    await profileRejected;
    await laterRejected;

    let liveSettled = false;
    void live.then(() => {
      liveSettled = true;
    });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(liveSettled).toBe(true);
    await live;
    expect(calls).toBeGreaterThan(1);
  });

  it("observe de janela nova acorda quem esperava o waitMs antigo", async () => {
    let calls = 0;
    let granted = false;
    const store: LimiterStore = {
      run: async (_script, _keys, args) => {
        calls += 1;
        if (args[0] === "observe_app" || args[0] === "observe_method") return "ok";
        if (granted) return reply(Number(args[4] ?? "1"), 0);
        return reply(0, 100_000);
      },
    };
    const limiter = new RedisRateLimiter({
      store,
      namespace: "fila",
      clock: () => Date.now(),
    });

    const pending = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "user",
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toBe(1);

    granted = true;
    await limiter.observeAppLimit("p:br1", [{ limit: 40, seconds: 1 }]);
    await vi.advanceTimersByTimeAsync(0);
    await pending;
    expect(calls).toBeGreaterThan(1);
  });
});
