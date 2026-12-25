import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RiotBusyError } from "./errors";
import { RIOT_METHOD } from "./limit-scope";
import { runRateLimiterContract } from "./limiter-contract";
import { LocalRateLimiter } from "./scheduler";
import { FALLBACK_WINDOW_FACTOR, RedisRateLimiter, type LimiterStore } from "./redis-limiter";

const REDIS_URL = process.env.REDIS_TEST_URL;
if (REDIS_URL === undefined || REDIS_URL === "") {
  throw new Error("REDIS_TEST_URL é obrigatória para os testes redis");
}
const redisUrl: string = REDIS_URL;

const SUMMONER = RIOT_METHOD.summonerByPuuid;
const clients: Redis[] = [];
const wallTimeout = setTimeout;

function sleepWall(ms: number): Promise<void> {
  return new Promise((resolve) => {
    wallTimeout(resolve, ms);
  });
}

function connect(): Redis {
  const redis = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
  clients.push(redis);
  return redis;
}

function storeOf(redis: Redis): LimiterStore {
  return {
    run: async (script, keys, args) => {
      if (redis.status === "wait") await redis.connect();
      else if (redis.status !== "ready") {
        await new Promise<void>((resolve, reject) => {
          const onReady = () => {
            redis.off("error", onError);
            resolve();
          };
          const onError = (error: Error) => {
            redis.off("ready", onReady);
            reject(error);
          };
          redis.once("ready", onReady);
          redis.once("error", onError);
        });
      }
      return redis.eval(script, keys.length, ...keys, ...args);
    },
  };
}

function namespace(): string {
  return `t${randomBytes(6).toString("hex")}`;
}

async function dropNamespace(redis: Redis, ns: string): Promise<void> {
  if (redis.status === "wait") await redis.connect();
  let cursor = "0";
  do {
    const [next, keys] = await redis.scan(cursor, "MATCH", `riot-limit:v1:${ns}:*`, "COUNT", 50);
    cursor = next;
    if (keys.length > 0) await redis.del(...keys);
  } while (cursor !== "0");
}

afterEach(async () => {
  await Promise.all(
    clients.splice(0).map(async (redis) => {
      if (redis.status === "wait" || redis.status === "end") {
        redis.disconnect();
        return;
      }
      await redis.quit();
    }),
  );
});

describe("contrato RateLimiter no RedisRateLimiter", () => {
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  runRateLimiterContract({
    create: () =>
      new RedisRateLimiter({
        store: storeOf(connect()),
        namespace: namespace(),
        clock: () => Date.now(),
        windowMarginMs: 0,
      }),
    advance: async (ms) => {
      // Deixa a ida ao Redis terminar antes de andar o relógio: o prazo de 500 ms
      // do comando também é um timer, e avançá-lo no meio da chamada a cancelaria.
      await sleepWall(150);
      await vi.advanceTimersByTimeAsync(ms);
      await sleepWall(150);
    },
  });
});

describe("RedisRateLimiter compartilhado", () => {
  it("dois processos no mesmo namespace somam no máximo 100 em 120 s", async () => {
    const ns = namespace();
    const a = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    const b = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    await a.observeAppLimit("p:br1", [{ limit: 100, seconds: 120 }]);
    await b.observeAppLimit("p:br1", [{ limit: 100, seconds: 120 }]);
    await a.observeMethodLimit("p:br1", SUMMONER, [{ limit: 100, seconds: 120 }]);
    await b.observeMethodLimit("p:br1", SUMMONER, [{ limit: 100, seconds: 120 }]);

    const grant = async (limiter: RedisRateLimiter) => {
      let ok = 0;
      await Promise.all(
        Array.from({ length: 60 }, () =>
          limiter
            .acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 })
            .then(() => {
              ok += 1;
            })
            .catch((error: unknown) => {
              expect(error).toBeInstanceOf(RiotBusyError);
            }),
        ),
      );
      return ok;
    };

    const [left, right] = await Promise.all([grant(a), grant(b)]);
    expect(left + right).toBe(100);
    await dropNamespace(connect(), ns);
  });

  it("429 visto por um processo bloqueia o outro", async () => {
    const ns = namespace();
    const a = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    const b = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    await a.blockApp("p:br1", Date.now() + 60_000);

    await expect(
      b.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 }),
    ).rejects.toBeInstanceOf(RiotBusyError);
    await dropNamespace(connect(), ns);
  });

  it("ingest para em 60, user-bulk em 75 e user chega a 100", async () => {
    const ns = namespace();
    const limiter = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    await limiter.observeAppLimit("p:br1", [{ limit: 100, seconds: 120 }]);
    await limiter.observeMethodLimit("p:br1", SUMMONER, [{ limit: 100, seconds: 120 }]);

    const take = async (priority: "user" | "user-bulk" | "ingest", times: number) => {
      let ok = 0;
      for (let i = 0; i < times; i += 1) {
        try {
          await limiter.acquire({ region: "br1", method: SUMMONER, priority, maxWaitMs: 0 });
          ok += 1;
        } catch (error) {
          expect(error).toBeInstanceOf(RiotBusyError);
        }
      }
      return ok;
    };

    expect(await take("ingest", 70)).toBe(60);
    expect(await take("user-bulk", 20)).toBe(15);
    expect(await take("user", 30)).toBe(25);
    await dropNamespace(connect(), ns);
  });

  it("limite 1 ainda atende ingest", async () => {
    const ns = namespace();
    const limiter = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 60 }]);
    await limiter.observeMethodLimit("p:br1", SUMMONER, [{ limit: 1, seconds: 60 }]);
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "ingest", maxWaitMs: 0 });
    await dropNamespace(connect(), ns);
  });

  it("namespace diferente não divide o limite", async () => {
    const first = new RedisRateLimiter({ store: storeOf(connect()), namespace: namespace() });
    const second = new RedisRateLimiter({ store: storeOf(connect()), namespace: namespace() });
    await first.observeAppLimit("p:br1", [{ limit: 1, seconds: 60 }]);
    await first.observeMethodLimit("p:br1", SUMMONER, [{ limit: 1, seconds: 60 }]);
    await first.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 });
    await second.observeAppLimit("p:br1", [{ limit: 1, seconds: 60 }]);
    await second.observeMethodLimit("p:br1", SUMMONER, [{ limit: 1, seconds: 60 }]);
    await second.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 });
  });

  it("rejeita na hora quando a próxima vaga vem depois do prazo", async () => {
    const ns = namespace();
    const limiter = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    await limiter.observeAppLimit("p:br1", [{ limit: 1, seconds: 10 }]);
    await limiter.observeMethodLimit("p:br1", SUMMONER, [{ limit: 1, seconds: 10 }]);
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
    const started = Date.now();
    await expect(
      limiter.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 200 }),
    ).rejects.toBeInstanceOf(RiotBusyError);
    expect(Date.now() - started).toBeLessThan(150);
    await dropNamespace(connect(), ns);
  });

  it("observe igual não gera segunda ida ao Redis", async () => {
    let calls = 0;
    const redis = connect();
    const inner = storeOf(redis);
    const store: LimiterStore = {
      run: async (script, keys, args) => {
        calls += 1;
        return inner.run(script, keys, args);
      },
    };
    const ns = namespace();
    const limiter = new RedisRateLimiter({ store, namespace: ns });
    const windows = [{ limit: 20, seconds: 1 }];
    await limiter.observeAppLimit("p:br1", windows);
    await limiter.observeAppLimit("p:br1", windows);
    expect(calls).toBe(1);
    await dropNamespace(redis, ns);
  });

  it("duas conexões com atraso de envio não passam de 20 chegadas em 1 s", async () => {
    const ns = namespace();
    const a = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    const b = new RedisRateLimiter({ store: storeOf(connect()), namespace: ns });
    const windows = [{ limit: 20, seconds: 1 }];
    await a.observeAppLimit("p:br1", windows);
    await b.observeAppLimit("p:br1", windows);
    await a.observeMethodLimit("p:br1", SUMMONER, windows);
    await b.observeMethodLimit("p:br1", SUMMONER, windows);

    const arrivals: number[] = [];
    const send = async (limiter: RedisRateLimiter) => {
      await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
      await sleepWall(Math.floor(Math.random() * 201));
      arrivals.push(Date.now());
    };

    await Promise.all(Array.from({ length: 50 }, (_, index) => send(index % 2 === 0 ? a : b)));

    arrivals.sort((left, right) => left - right);
    let peak = 0;
    for (const at of arrivals) {
      const inWindow = arrivals.filter((stamp) => stamp > at - 1_000 && stamp <= at).length;
      if (inWindow > peak) peak = inWindow;
    }
    expect(peak).toBeLessThanOrEqual(20);
    await dropNamespace(connect(), ns);
  });
});

describe("RedisRateLimiter margem padrão da janela", () => {
  beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("20 concedidas em t=0, a 21ª não sai em t=1000 e sai em t=1250", async () => {
    const ns = namespace();
    const redis = connect();
    const limiter = new RedisRateLimiter({
      store: storeOf(redis),
      namespace: ns,
      clock: () => Date.now(),
    });
    const windows = [{ limit: 20, seconds: 1 }];
    await limiter.observeAppLimit("p:br1", windows);
    await limiter.observeMethodLimit("p:br1", SUMMONER, windows);

    const raw = await redis.get(`riot-limit:v1:${ns}:p:br1`);
    expect(raw).toContain("[20,1]");
    expect(raw).not.toContain("1250");

    for (let i = 0; i < 20; i += 1) {
      await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
    }

    let granted = false;
    const pending = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => {
        granted = true;
      });
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(1_000);
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(249);
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await sleepWall(150);
    await pending;
    expect(granted).toBe(true);
    await dropNamespace(redis, ns);
  });

  it("100 em 120 s, a próxima só em 120250", async () => {
    const ns = namespace();
    const limiter = new RedisRateLimiter({
      store: storeOf(connect()),
      namespace: ns,
      clock: () => Date.now(),
    });
    const windows = [{ limit: 100, seconds: 120 }];
    await limiter.observeAppLimit("p:br1", windows);
    await limiter.observeMethodLimit("p:br1", SUMMONER, windows);

    for (let i = 0; i < 100; i += 1) {
      await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user" });
    }

    let granted = false;
    const pending = limiter
      .acquire({ region: "br1", method: SUMMONER, priority: "user" })
      .then(() => {
        granted = true;
      });
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(120_000);
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(249);
    await sleepWall(150);
    expect(granted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await sleepWall(150);
    await pending;
    expect(granted).toBe(true);
    await dropNamespace(connect(), ns);
  });
});

describe("RedisRateLimiter sem Redis", () => {
  it("site concede pelo fallback e volta ao Redis", async () => {
    let fail = true;
    const redis = connect();
    const inner = storeOf(redis);
    const store: LimiterStore = {
      run: async (script, keys, args) => {
        if (fail) throw new Error("redis fora");
        return inner.run(script, keys, args);
      },
    };
    let now = Date.now();
    const limiter = new RedisRateLimiter({
      store,
      namespace: namespace(),
      fallback: new LocalRateLimiter(() => now, FALLBACK_WINDOW_FACTOR),
      clock: () => now,
    });
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 });
    fail = false;
    now += 5_000;
    await limiter.acquire({ region: "br1", method: SUMMONER, priority: "user", maxWaitMs: 0 });
  });

  it("worker espera e rejeita em 30 s", async () => {
    const store: LimiterStore = {
      run: async () => {
        throw new Error("redis fora");
      },
    };
    let now = 0;
    const limiter = new RedisRateLimiter({
      store,
      namespace: namespace(),
      clock: () => now,
    });
    const pending = limiter.acquire({
      region: "br1",
      method: SUMMONER,
      priority: "ingest",
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    now = 30_000;
    await expect(pending).rejects.toBeInstanceOf(RiotBusyError);
  }, 40_000);
});
