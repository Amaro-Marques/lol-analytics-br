import { describe, expect, it, vi } from "vitest";
import type { RiotClientOptions } from "@lol/riot/client";

const { built } = vi.hoisted(() => ({ built: [] as RiotClientOptions[] }));

vi.mock("@lol/riot/client", () => ({
  createRiotClient: (options: RiotClientOptions) => {
    built.push(options);
    return {};
  },
}));

import { getRefreshRiotClient, getRiotClient } from "./riot";

describe("clientes da Riot do web", () => {
  it("dividem o mesmo limiter, e só o da atualização tem prazo e uma repetição", () => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");

    expect(getRiotClient()).toBe(getRiotClient());
    expect(getRefreshRiotClient()).toBe(getRefreshRiotClient());

    const [visit, refresh] = built;
    expect(built).toHaveLength(2);
    expect(visit?.limiter).toBeDefined();
    expect(refresh?.limiter).toBe(visit?.limiter);
    expect(visit).not.toHaveProperty("maxLimiterWaitMs");
    expect(visit).not.toHaveProperty("maxRetries");
    expect(refresh).toMatchObject({ maxLimiterWaitMs: 8_000, maxRetries: 1 });
    vi.unstubAllEnvs();
  });
});
