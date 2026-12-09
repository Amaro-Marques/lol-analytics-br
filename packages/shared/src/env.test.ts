import { describe, expect, it } from "vitest";

import { parseServerEnv } from "./env";

const validEnv = {
  RIOT_API_KEY: "RGAPI-test-key",
  DATABASE_URL: "postgres://lol:lol@localhost:5432/lol_analytics",
  REDIS_URL: "redis://localhost:6379",
};

describe("parseServerEnv", () => {
  it("aplica os padrões quando só os segredos são informados", () => {
    const env = parseServerEnv(validEnv);

    expect(env.INGEST_REGIONS).toEqual(["br1"]);
    expect(env.INGEST_MIN_TIER).toBe("DIAMOND");
    expect(env.NODE_ENV).toBe("development");
  });

  it("normaliza a lista de regiões: caixa, espaços e duplicados", () => {
    const env = parseServerEnv({ ...validEnv, INGEST_REGIONS: " BR1, kr ,br1,, " });

    expect(env.INGEST_REGIONS).toEqual(["br1", "kr"]);
  });

  it("rejeita quando RIOT_API_KEY está ausente", () => {
    const { RIOT_API_KEY: _omitida, ...semChave } = validEnv;

    expect(() => parseServerEnv(semChave)).toThrow(/RIOT_API_KEY/);
  });

  it("rejeita DATABASE_URL que não é uma URL", () => {
    expect(() => parseServerEnv({ ...validEnv, DATABASE_URL: "nao-e-url" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("rejeita região fora do registro", () => {
    expect(() => parseServerEnv({ ...validEnv, INGEST_REGIONS: "br1,xx9" })).toThrow(
      /INGEST_REGIONS/,
    );
  });

  it("rejeita lista de regiões vazia", () => {
    expect(() => parseServerEnv({ ...validEnv, INGEST_REGIONS: " , " })).toThrow(
      /ao menos uma região/,
    );
  });

  it("rejeita elo mínimo inválido", () => {
    expect(() => parseServerEnv({ ...validEnv, INGEST_MIN_TIER: "UNRANKED" })).toThrow(
      /INGEST_MIN_TIER/,
    );
  });

  it("aceita RIOT_API_BASE_URL vazia e guarda uma URL de teste", () => {
    expect(
      parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "  " }).RIOT_API_BASE_URL,
    ).toBeUndefined();
    expect(
      parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "http://127.0.0.1:4010" }).RIOT_API_BASE_URL,
    ).toBe("http://127.0.0.1:4010");
  });

  it("rejeita RIOT_API_BASE_URL que não é uma URL", () => {
    expect(() => parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "nao-e-url" })).toThrow(
      /RIOT_API_BASE_URL/,
    );
  });
});
