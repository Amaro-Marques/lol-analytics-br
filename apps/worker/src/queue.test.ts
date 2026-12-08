import { describe, expect, it } from "vitest";
import { DEFAULT_INGEST_CONFIG } from "./config";
import { FAILED_KEEP_SECONDS } from "./queue";

describe("retenção de jobs falhos", () => {
  it("fica em 15 minutos, dentro da janela em que a coleta de ids se repete", () => {
    expect(FAILED_KEEP_SECONDS).toBe(15 * 60);
    expect(FAILED_KEEP_SECONDS * 1000).toBeLessThan(DEFAULT_INGEST_CONFIG.refreshAfterMs);
  });
});
