import { afterEach, beforeEach, describe, vi } from "vitest";
import { runRateLimiterContract } from "./limiter-contract";
import { LocalRateLimiter } from "./scheduler";

describe("contrato RateLimiter no RequestScheduler", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  runRateLimiterContract({
    create: () => new LocalRateLimiter(),
    advance: async (ms) => {
      await vi.advanceTimersByTimeAsync(ms);
    },
  });
});
