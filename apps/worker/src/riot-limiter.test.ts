import { describe, expect, it } from "vitest";
import { createWorkerRiotLimiter } from "./riot-limiter";

describe("createWorkerRiotLimiter", () => {
  it("close não rejeita com a porta do Redis fechada", async () => {
    const warnings: string[] = [];
    const { limiter, close } = createWorkerRiotLimiter({
      apiKey: "RGAPI-test",
      redisUrl: "redis://127.0.0.1:59999",
      logger: {
        warn: (message: string) => {
          warnings.push(message);
        },
      },
    });

    const pending = limiter.acquire({
      region: "br1",
      method: "summoner-v4/by-puuid",
      priority: "ingest",
      maxWaitMs: 0,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expect(close()).resolves.toBeUndefined();
    void pending.catch(() => undefined);
    expect(warnings.length).toBeLessThanOrEqual(1);
  });
});
