import { describe, expect, it } from "vitest";
import { createMetrics } from "./metrics";

describe("createMetrics", () => {
  it("conta 429, 5xx, jobs e a latência média da janela", () => {
    const metrics = createMetrics();

    metrics.riotResponse({ status: 200, path: "/a", durationMs: 100 });
    metrics.riotResponse({ status: 429, path: "/a", durationMs: 50 });
    metrics.riotResponse({ status: 503, path: "/b", durationMs: 200 });
    metrics.jobCompleted();
    metrics.jobFailed();

    expect(metrics.takeWindow()).toEqual({
      riotRequests: 3,
      riot429: 1,
      riot5xx: 1,
      avgLatencyMs: 117,
      jobsCompleted: 1,
      jobsFailed: 1,
    });
  });

  it("zera a janela ao ser lida", () => {
    const metrics = createMetrics();
    metrics.jobCompleted();
    metrics.takeWindow();

    expect(metrics.takeWindow()).toEqual({
      riotRequests: 0,
      riot429: 0,
      riot5xx: 0,
      avgLatencyMs: null,
      jobsCompleted: 0,
      jobsFailed: 0,
    });
  });
});
