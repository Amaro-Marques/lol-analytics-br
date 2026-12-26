import { afterEach, describe, expect, it, vi } from "vitest";

import { parseServerEnv } from "./env";

const validEnv = {
  RIOT_API_KEY: "RGAPI-test-key",
  DATABASE_URL: "postgres://lol:lol@localhost:5432/lol_analytics",
  REDIS_URL: "redis://localhost:6379",
};

describe("parseServerEnv", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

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

  it("aceita DATABASE_URL postgres e postgresql, e REDIS_URL redis e rediss", () => {
    expect(
      parseServerEnv({ ...validEnv, DATABASE_URL: "postgresql://lol:lol@localhost:5432/lol" })
        .DATABASE_URL,
    ).toBe("postgresql://lol:lol@localhost:5432/lol");
    expect(parseServerEnv({ ...validEnv, REDIS_URL: "rediss://localhost:6379" }).REDIS_URL).toBe(
      "rediss://localhost:6379",
    );
    expect(
      parseServerEnv({
        ...validEnv,
        RIOT_LIMIT_REDIS_URL: "rediss://localhost:6379",
      }).RIOT_LIMIT_REDIS_URL,
    ).toBe("rediss://localhost:6379");
  });

  it("aceita redis sem TLS em production", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(
      parseServerEnv({
        ...validEnv,
        NODE_ENV: "production",
        REDIS_URL: "redis://localhost:6379",
      }).REDIS_URL,
    ).toBe("redis://localhost:6379");
    expect(warn).not.toHaveBeenCalled();
  });

  it("rejeita protocolo fora da lista e não mostra o valor", () => {
    const secretDb = "mysql://lol:super-secret@localhost:3306/lol";
    const secretRedis = "http://lol:super-secret@localhost:6379";
    expect(() => parseServerEnv({ ...validEnv, DATABASE_URL: secretDb })).toThrow(/DATABASE_URL/);
    expect(() => parseServerEnv({ ...validEnv, REDIS_URL: secretRedis })).toThrow(/REDIS_URL/);
    expect(() => parseServerEnv({ ...validEnv, RIOT_LIMIT_REDIS_URL: secretRedis })).toThrow(
      /RIOT_LIMIT_REDIS_URL/,
    );
    for (const env of [
      { ...validEnv, DATABASE_URL: secretDb },
      { ...validEnv, REDIS_URL: secretRedis },
      { ...validEnv, RIOT_LIMIT_REDIS_URL: secretRedis },
    ]) {
      try {
        parseServerEnv(env);
      } catch (error) {
        expect(String(error)).not.toMatch(/super-secret|mysql:\/\/|http:\/\//);
      }
    }
  });

  it("rejeita região fora do registro", () => {
    expect(() => parseServerEnv({ ...validEnv, INGEST_REGIONS: "br1,xx9" })).toThrow(
      /INGEST_REGIONS/,
    );
  });

  it("rejeita região do cluster sea enquanto enabled for false", () => {
    expect(() => parseServerEnv({ ...validEnv, INGEST_REGIONS: "br1,oc1" })).toThrow(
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

  it("aceita RIOT_API_BASE_URL vazia e um subdomínio https da Riot", () => {
    expect(
      parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "  " }).RIOT_API_BASE_URL,
    ).toBeUndefined();
    expect(
      parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "https://br1.api.riotgames.com" })
        .RIOT_API_BASE_URL,
    ).toBe("https://br1.api.riotgames.com");
    expect(
      parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: "https://americas.api.riotgames.com" })
        .RIOT_API_BASE_URL,
    ).toBe("https://americas.api.riotgames.com");
  });

  it("rejeita host de fora, truque com @, http e porta na API da Riot", () => {
    for (const url of [
      "https://evil.example",
      "https://br1.api.riotgames.com@evil.example",
      "https://user:pass@br1.api.riotgames.com",
      "http://br1.api.riotgames.com",
      "https://br1.api.riotgames.com:8443",
      "https://br1.api.riotgames.com.",
      "https://evilapi.riotgames.com",
      "https://br1.api.riotgames.com.evil",
      "https://api.riotgames.com",
      "https://br1.api.riotgames.com/extra",
      "https://br1.api.riotgames.com?x=1",
      "https://evil.com#@br1.api.riotgames.com",
      "nao-e-url",
    ]) {
      expect(() => parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: url }), url).toThrow(
        /RIOT_API_BASE_URL/,
      );
    }
  });

  it("aceita host local só com E2E=1, inclusive o que o parser normaliza para loopback", () => {
    const local = [
      "http://127.0.0.1:4010",
      "http://localhost:4010",
      "http://[::1]:4010",
      "https://127.0.0.1",
      "http://127.1:4010",
      "http://2130706433:4010",
    ];
    for (const url of local) {
      expect(() => parseServerEnv({ ...validEnv, RIOT_API_BASE_URL: url }), url).toThrow(/E2E=1/);
      expect(
        parseServerEnv({ ...validEnv, E2E: "1", RIOT_API_BASE_URL: url }).RIOT_API_BASE_URL,
      ).toBe(url);
    }
  });

  it("avisa no boot quando E2E=1 está ligado em production", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    parseServerEnv({
      ...validEnv,
      NODE_ENV: "production",
      E2E: "1",
      RIOT_API_BASE_URL: "http://127.0.0.1:4010",
    });

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/E2E=1/));
  });

  it("não avisa E2E=1 quando o processo não está em production", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    parseServerEnv({
      ...validEnv,
      NODE_ENV: "test",
      E2E: "1",
      RIOT_API_BASE_URL: "http://127.0.0.1:4010",
    });

    expect(warn).not.toHaveBeenCalled();
  });

  it("rejeita E2E=1 com VERCEL=1 e cita só os nomes", () => {
    expect(() => parseServerEnv({ ...validEnv, E2E: "1", VERCEL: "1" })).toThrow(/E2E/);
    expect(() => parseServerEnv({ ...validEnv, E2E: "1", VERCEL: "1" })).toThrow(/VERCEL/);
    try {
      parseServerEnv({ ...validEnv, E2E: "1", VERCEL: "1" });
    } catch (error) {
      expect(String(error)).not.toMatch(/RGAPI-test-key|localhost:5432/);
    }
  });

  it("rejeita E2E e VERCEL com espaço, como o schema já normaliza", () => {
    const local = "http://127.0.0.1:4010";
    for (const e2e of ["1 ", " 1", "1\n"]) {
      expect(
        () =>
          parseServerEnv({
            ...validEnv,
            E2E: e2e,
            VERCEL: "1",
            RIOT_API_BASE_URL: local,
          }),
        e2e,
      ).toThrow(/E2E/);
    }
    for (const vercel of ["1 ", " 1", "1\n"]) {
      expect(
        () =>
          parseServerEnv({
            ...validEnv,
            E2E: "1",
            VERCEL: vercel,
            RIOT_API_BASE_URL: local,
          }),
        vercel,
      ).toThrow(/VERCEL/);
    }
  });

  it("aceita E2E=1 sem VERCEL, inclusive em production", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseServerEnv({ ...validEnv, E2E: "1" }).E2E).toBe("1");
    expect(
      parseServerEnv({
        ...validEnv,
        NODE_ENV: "production",
        E2E: "1",
        RIOT_API_BASE_URL: "http://127.0.0.1:4010",
      }).E2E,
    ).toBe("1");
    expect(warn).toHaveBeenCalled();
  });

  it("rejeita localhost com ponto no fim e host que só imita o loopback", () => {
    for (const url of [
      "http://localhost.",
      "http://127.0.0.1.nip.io",
      "http://localhost.evil.com",
    ]) {
      expect(() => parseServerEnv({ ...validEnv, E2E: "1", RIOT_API_BASE_URL: url }), url).toThrow(
        /RIOT_API_BASE_URL/,
      );
    }
  });
});
