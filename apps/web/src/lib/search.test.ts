import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import BuscaPage from "@/app/busca/page";
import { searchFailure } from "./search";

function stubIngestRegions(regions: string): void {
  vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
  vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
  vi.stubEnv("REDIS_URL", "redis://localhost:6379");
  vi.stubEnv("INGEST_REGIONS", regions);
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof error.digest === "string" &&
    error.digest.startsWith("NEXT_REDIRECT")
  );
}

async function renderBusca(params: Record<string, string>): Promise<string> {
  let page: ReactNode;
  try {
    page = await BuscaPage({ searchParams: Promise.resolve(params) });
  } catch (error) {
    if (isRedirect(error)) {
      throw new Error("a busca redirecionou em vez de explicar a região", { cause: error });
    }
    throw error;
  }
  return renderToStaticMarkup(createElement(() => page));
}

describe("searchFailure", () => {
  it("pede o Riot ID quando a página abre sem busca", () => {
    expect(searchFailure({ regionValid: true, riotIdValid: false, riotIdEmpty: true })).toEqual({
      title: "Buscar invocador",
      detail: expect.stringContaining("Nome#TAG"),
      alert: false,
    });
  });

  it("aponta o formato quando o Riot ID foi digitado errado", () => {
    const failure = searchFailure({ regionValid: true, riotIdValid: false, riotIdEmpty: false });
    expect(failure.title).toBe("Riot ID inválido");
    expect(failure.alert).toBe(true);
  });

  it("aponta a região quando só ela está fora da lista", () => {
    const failure = searchFailure({ regionValid: false, riotIdValid: true, riotIdEmpty: false });
    expect(failure.title).toBe("Região indisponível");
    expect(failure.detail).toContain("seletor");
  });

  it("junta os dois problemas quando região e Riot ID falham", () => {
    const failure = searchFailure({ regionValid: false, riotIdValid: false, riotIdEmpty: false });
    expect(failure.title).toBe("Busca inválida");
    expect(failure.detail).toContain("região");
    expect(failure.detail).toContain("Nome#TAG");
  });

  it("diz que a região ainda não está disponível quando ela existe, mas o site não a atende", () => {
    const failure = searchFailure({
      regionValid: false,
      regionUnsupported: true,
      riotIdValid: true,
      riotIdEmpty: false,
    });
    expect(failure).toEqual({
      title: "Região ainda não disponível",
      detail:
        "Essa região está cadastrada, mas o site ainda não a atende. Escolha uma das regiões do seletor e busque de novo.",
      alert: true,
    });
  });

  it("junta a região não atendida com o Riot ID inválido", () => {
    const failure = searchFailure({
      regionValid: false,
      regionUnsupported: true,
      riotIdValid: false,
      riotIdEmpty: false,
    });
    expect(failure.title).toBe("Busca inválida");
    expect(failure.detail).toContain("Região ainda não disponível");
    expect(failure.detail).toContain("Nome#TAG");
    expect(failure.alert).toBe(true);
  });
});

describe("página /busca", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("com INGEST_REGIONS=br1, region=kr mostra que a região ainda não está disponível", async () => {
    stubIngestRegions("br1");
    const html = await renderBusca({ region: "kr", riotId: "Nome#BR1" });
    expect(html).toContain("Região ainda não disponível");
    expect(html).toContain('value="br1"');
    expect(html).not.toContain('value="kr"');
  });

  it("região desconhecida continua com o aviso genérico", async () => {
    stubIngestRegions("br1");
    const html = await renderBusca({ region: "xx9", riotId: "Nome#BR1" });
    expect(html).toContain("Região indisponível");
    expect(html).not.toContain("Região ainda não disponível");
  });

  it("região do cluster sea, conhecida e desligada, usa o aviso de ainda não disponível", async () => {
    stubIngestRegions("br1");
    const html = await renderBusca({ region: "oc1", riotId: "Nome#BR1" });
    expect(html).toContain("Região ainda não disponível");
  });

  it("região servida com Riot ID válido segue para o perfil", async () => {
    stubIngestRegions("br1");
    await expect(
      BuscaPage({ searchParams: Promise.resolve({ region: "br1", riotId: "Nome#BR1" }) }),
    ).rejects.toSatisfy(isRedirect);
  });
});
