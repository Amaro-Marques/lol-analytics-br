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
  getVisitRiotClient,
} from "./riot";

describe("clientes da Riot do web", () => {
  it("dividem o mesmo limiter; visita, atualização e ao vivo têm prazo", () => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");

    expect(getVisitRiotClient()).toBe(getVisitRiotClient());
    expect(getRefreshRiotClient()).toBe(getRefreshRiotClient());
    expect(getLiveRiotClient()).toBe(getLiveRiotClient());
    expect(getLiveBulkRiotClient()).toBe(getLiveBulkRiotClient());

    const [visit, refresh, live, bulk] = built;
    expect(built).toHaveLength(4);
    expect(visit?.limiter).toBeDefined();
    expect(refresh?.limiter).toBe(visit?.limiter);
    expect(live?.limiter).toBe(visit?.limiter);
    expect(bulk?.limiter).toBe(visit?.limiter);
    expect(visit).toMatchObject({ maxLimiterWaitMs: 8_000 });
    expect(visit).not.toHaveProperty("maxRetries");
    expect(refresh).toMatchObject({ maxLimiterWaitMs: 8_000, maxRetries: 1 });
    expect(live).toMatchObject({ maxLimiterWaitMs: 8_000 });
    expect(bulk).toMatchObject({ maxLimiterWaitMs: 30_000 });
    vi.unstubAllEnvs();
  });
});
