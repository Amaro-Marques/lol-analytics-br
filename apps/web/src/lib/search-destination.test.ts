import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "@/proxy";
import { searchDestination } from "./search";

beforeEach(() => {
  vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
  vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("INGEST_REGIONS", "br1,na1");
  vi.stubEnv("LIVE_GAME_ENABLED", "true");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const to = (query: string | Record<string, string>) =>
  searchDestination(new URLSearchParams(query));

describe("searchDestination", () => {
  it("leva ao perfil, na região padrão quando ela não vem", () => {
    expect(to({ riotId: "Foo#BR1" })).toBe("/invocador/br1/Foo/BR1");
    expect(to({ riotId: "Foo#NA1", region: "NA1" })).toBe("/invocador/na1/Foo/NA1");
  });

  it("codifica acento e espaço", () => {
    expect(to({ riotId: "São João#BR1" })).toBe("/invocador/br1/S%C3%A3o%20Jo%C3%A3o/BR1");
  });

  it("recusa região desconhecida ou não atendida", () => {
    expect(to({ riotId: "Foo#BR1", region: "xx" })).toBeNull();
    expect(to({ riotId: "Foo#BR1", region: "euw1" })).toBeNull();
  });

  it("trata parâmetro repetido como ausente", () => {
    expect(to("riotId=Foo%23BR1&riotId=Bar%23BR1")).toBeNull();
    expect(to("riotId=Foo%23BR1&region=na1&region=xx")).toBe("/invocador/br1/Foo/BR1");
    expect(to("riotId=Foo%23BR1&destino=ao-vivo&destino=ao-vivo")).toBe("/invocador/br1/Foo/BR1");
  });

  it("só leva ao ao vivo quando ele está ligado", () => {
    expect(to({ riotId: "Foo#BR1", destino: "ao-vivo" })).toBe("/invocador/br1/Foo/BR1/ao-vivo");

    vi.stubEnv("LIVE_GAME_ENABLED", "false");
    expect(to({ riotId: "Foo#BR1", destino: "ao-vivo" })).toBe("/invocador/br1/Foo/BR1");
  });

  it.each(["a/b/c", "nome?x", "50%off", "//evil.com", "\\\\evil", "a#b"])(
    "recusa o nome %s",
    (name) => {
      expect(to({ riotId: `${name}#BR1` })).toBeNull();
    },
  );
});

describe("proxy de /busca", () => {
  const request = (query: string) => new NextRequest(`https://site.example/busca?${query}`);

  it("só vale para /busca", () => {
    expect(config).toEqual({ matcher: "/busca" });
  });

  it("responde 307 na mesma origem, sem repetir a busca na URL", () => {
    const response = proxy(request("riotId=Foo%23BR1&region=br1"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://site.example/invocador/br1/Foo/BR1");
  });

  it.each(["", "riotId=ab", "riotId=%2F%2Fevil.com%23BR1", "riotId=Foo%23BR1&region=xx"])(
    "deixa a página explicar quando a busca é inválida (%s)",
    (query) => {
      const response = proxy(request(query));

      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
    },
  );
});
