import { describe, expect, it, vi } from "vitest";
import type { RiotClientOptions } from "@lol/riot/client";

const { built } = vi.hoisted(() => ({ built: [] as RiotClientOptions[] }));

vi.mock("@lol/riot/client", () => ({
  createRiotClient: (options: RiotClientOptions) => {
    built.push(options);
    return {};
  },
}));

import {
  getLiveBulkRiotClient,
  getLiveRiotClient,
  getRefreshRiotClient,
  getRiotClient,
  getVisitRiotClient,
} from "./riot";

describe("clientes da Riot do web", () => {
  it("dividem o mesmo limiter; visita, atualização e ao vivo têm prazo", () => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");

    expect(getRiotClient()).toBe(getRiotClient());
    expect(getVisitRiotClient()).toBe(getVisitRiotClient());
    expect(getRefreshRiotClient()).toBe(getRefreshRiotClient());
    expect(getLiveRiotClient()).toBe(getLiveRiotClient());
    expect(getLiveBulkRiotClient()).toBe(getLiveBulkRiotClient());

    const [shared, visit, refresh, live, bulk] = built;
    expect(built).toHaveLength(5);
    expect(shared?.limiter).toBeDefined();
    expect(visit?.limiter).toBe(shared?.limiter);
    expect(refresh?.limiter).toBe(shared?.limiter);
    expect(live?.limiter).toBe(shared?.limiter);
    expect(bulk?.limiter).toBe(shared?.limiter);
    expect(shared).not.toHaveProperty("maxLimiterWaitMs");
    expect(shared).not.toHaveProperty("maxRetries");
    expect(visit).toMatchObject({ maxLimiterWaitMs: 8_000 });
    expect(visit).not.toHaveProperty("maxRetries");
    expect(refresh).toMatchObject({ maxLimiterWaitMs: 8_000, maxRetries: 1 });
    expect(live).toMatchObject({ maxLimiterWaitMs: 8_000 });
    expect(bulk).toMatchObject({ maxLimiterWaitMs: 30_000 });
    vi.unstubAllEnvs();
  });
});
