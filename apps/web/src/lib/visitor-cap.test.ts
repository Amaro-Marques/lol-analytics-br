import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { redisState, counts, ttls } = vi.hoisted(() => ({
  redisState: { status: "ready", fail: false },
  counts: new Map<string, number>(),
  ttls: new Map<string, number>(),
}));

vi.mock("ioredis", () => ({
  Redis: class {
    get status() {
      return redisState.status;
    }
    once() {}
    on() {}
    off() {}
    async eval(_script: string, _n: number, key: string, limit: string, window: string) {
      if (redisState.fail) throw new Error("redis down");
      const current = counts.get(key) ?? 0;
      if (current >= Number(limit)) {
        return [0, ttls.get(key) ?? Number(window)];
      }
      const next = current + 1;
      counts.set(key, next);
      if (next === 1) ttls.set(key, Number(window));
      return [1, ttls.get(key) ?? Number(window)];
    }
  },
}));

import { VisitorLimitError, countVisitor, visitorCapKey } from "./visitor-cap";

describe("teto por visitante", () => {
  beforeEach(() => {
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    counts.clear();
    ttls.clear();
    redisState.status = "ready";
    redisState.fail = false;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("a quinta busca de perfil do mesmo visitante é recusada", async () => {
    for (let i = 0; i < 4; i += 1) await countVisitor("profile", "abcdabcdabcdabcd");
    await expect(countVisitor("profile", "abcdabcdabcdabcd")).rejects.toBeInstanceOf(
      VisitorLimitError,
    );
    expect(counts.get(visitorCapKey("profile", "abcdabcdabcdabcd"))).toBe(4);
  });

  it("dois visitantes não se afetam", async () => {
    for (let i = 0; i < 4; i += 1) await countVisitor("profile", "aaaaaaaaaaaaaaaa");
    await expect(countVisitor("profile", "bbbbbbbbbbbbbbbb")).resolves.toBeUndefined();
  });

  it("sem visitante não conta", async () => {
    await expect(countVisitor("profile", null)).resolves.toBeUndefined();
    expect(counts.size).toBe(0);
  });

  it("Redis fora não aplica o teto", async () => {
    redisState.fail = true;
    await expect(countVisitor("profile", "abcdabcdabcdabcd")).resolves.toBeUndefined();
  });
});
