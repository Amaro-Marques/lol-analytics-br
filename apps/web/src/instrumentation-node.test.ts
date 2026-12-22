import { afterEach, describe, expect, it, vi } from "vitest";

import { validateEnvOrExit } from "./instrumentation-node";

const validEnv = {
  RIOT_API_KEY: "RGAPI-secret-must-not-leak",
  DATABASE_URL: "postgres://lol:lol@localhost:5432/lol_analytics",
  REDIS_URL: "redis://localhost:6379",
};

function stubValidEnv(): void {
  vi.stubEnv("RIOT_API_KEY", validEnv.RIOT_API_KEY);
  vi.stubEnv("DATABASE_URL", validEnv.DATABASE_URL);
  vi.stubEnv("REDIS_URL", validEnv.REDIS_URL);
}

describe("validateEnvOrExit", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("encerra com código 1 e registra INGEST_REGIONS sem o valor da chave", () => {
    stubValidEnv();
    vi.stubEnv("INGEST_REGIONS", "oc1");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

    validateEnvOrExit();

    expect(exit).toHaveBeenCalledWith(1);
    expect(error).toHaveBeenCalledOnce();
    const logged = String(error.mock.calls[0]?.[0] ?? "");
    expect(logged).toMatch(/INGEST_REGIONS/);
    expect(logged).not.toContain(validEnv.RIOT_API_KEY);
  });

  it("não encerra com INGEST_REGIONS válida", () => {
    stubValidEnv();
    vi.stubEnv("INGEST_REGIONS", "kr,br1");
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

    validateEnvOrExit();

    expect(exit).not.toHaveBeenCalled();
  });

  it("não encerra sem INGEST_REGIONS, porque o padrão é br1", () => {
    stubValidEnv();
    vi.stubEnv("INGEST_REGIONS", undefined);
    const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

    validateEnvOrExit();

    expect(exit).not.toHaveBeenCalled();
  });
});
