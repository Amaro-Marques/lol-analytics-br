import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VISITOR_CAP_SCRIPT } from "./visitor-cap";

const url = process.env.REDIS_TEST_URL ?? "";
const ns = `visitor-cap-test:${Math.random().toString(16).slice(2)}`;

describe("script do teto por visitante", () => {
  let redis: Redis;

  beforeAll(() => {
    redis = new Redis(url);
  });

  afterAll(async () => {
    await redis.del(`${ns}:one`);
    await redis.quit();
  });

  it("a recusa não incrementa nem estende o prazo", async () => {
    const key = `${ns}:one`;
    const run = () =>
      redis.eval(VISITOR_CAP_SCRIPT, 1, key, "2", "120000") as Promise<[number, number]>;

    expect(await run()).toEqual([1, expect.any(Number)]);
    expect(await run()).toEqual([1, expect.any(Number)]);
    const ttlBefore = await redis.pttl(key);
    const refused = await run();
    expect(refused[0]).toBe(0);
    expect(await redis.get(key)).toBe("2");
    const ttlAfter = await redis.pttl(key);
    expect(ttlAfter).toBeLessThanOrEqual(ttlBefore);
    expect(ttlAfter).toBeGreaterThan(0);
  });
});
