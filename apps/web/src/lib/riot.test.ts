import { describe, expect, it, vi } from "vitest";
import type { RiotClientOptions } from "@lol/riot/client";

const { built } = vi.hoisted(() => ({ built: [] as RiotClientOptions[] }));

vi.mock("@lol/riot/client", () => ({
  createRiotClient: (options: RiotClientOptions) => {
    built.push(options);
    return {};
  },
}));

import { getRefreshRiotClient, getRiotClient, getVisitRiotClient } from "./riot";

describe("clientes da Riot do web", () => {
  it("dividem o mesmo limiter; visita e atualização têm prazo, a partida ao vivo não", () => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");

    expect(getRiotClient()).toBe(getRiotClient());
    expect(getVisitRiotClient()).toBe(getVisitRiotClient());
    expect(getRefreshRiotClient()).toBe(getRefreshRiotClient());

    const [shared, visit, refresh] = built;
    expect(built).toHaveLength(3);
    expect(shared?.limiter).toBeDefined();
    expect(visit?.limiter).toBe(shared?.limiter);
    expect(refresh?.limiter).toBe(shared?.limiter);
    expect(shared).not.toHaveProperty("maxLimiterWaitMs");
    expect(shared).not.toHaveProperty("maxRetries");
    expect(visit).toMatchObject({ maxLimiterWaitMs: 8_000 });
    expect(visit).not.toHaveProperty("maxRetries");
    expect(refresh).toMatchObject({ maxLimiterWaitMs: 8_000, maxRetries: 1 });
    vi.unstubAllEnvs();
  });
});
