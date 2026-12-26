import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SummonerMissing } from "./summoner-missing";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    readonly href: string;
    readonly children?: ReactNode;
  }) => createElement("a", { href, ...props }, children),
}));

// A busca tem os testes dela; aqui só importa com que valores a página a preenche.
vi.mock("./riot-id-search", () => ({
  RiotIdSearch: (props: Record<string, unknown>) =>
    createElement("output", { "data-busca": JSON.stringify(props) }),
}));

function html(props: Partial<ComponentProps<typeof SummonerMissing>> = {}) {
  return renderToStaticMarkup(
    createElement(SummonerMissing, {
      region: "br1",
      gameName: "Fulano",
      tagLine: "BR9",
      destination: "perfil",
      ...props,
    }),
  );
}

function search(markup: string): unknown {
  const raw = markup.match(/data-busca="([^"]*)"/)?.[1] ?? "null";
  return JSON.parse(raw.replaceAll("&quot;", '"'));
}

/** O texto da tela, sem as marcas. */
function text(markup: string): string {
  return markup.replaceAll(/<[^>]+>/g, "");
}

describe("invocador não encontrado", () => {
  // `getServedRegions` valida o env inteiro, como no boot.
  beforeEach(() => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("INGEST_REGIONS", "br1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("mostra o Riot ID e a região buscados, e o caminho de volta", () => {
    const markup = html();
    expect(text(markup)).toContain("Não encontramos Fulano#BR9 em Brasil");
    expect(markup).toContain('<span translate="no">Fulano#BR9</span>');
    expect(markup).toContain('href="/"');
    expect(markup).not.toContain("não tem League of Legends");
  });

  it("conta sem LoL tem texto próprio", () => {
    const markup = html({ withoutLol: true });
    expect(text(markup)).toContain("Fulano#BR9 não tem League of Legends no Brasil");
    expect(text(markup)).not.toContain("Não encontramos");
  });

  it("só sugere outra região quando o site atende mais de uma", () => {
    const suggestion = "escolha essa região na busca";
    expect(text(html({ withoutLol: true }))).not.toContain(suggestion);
    vi.stubEnv("INGEST_REGIONS", "br1,euw1");
    expect(text(html({ withoutLol: true }))).toContain(suggestion);
  });

  it("devolve a busca preenchida, no mesmo destino", () => {
    for (const destination of ["perfil", "ao-vivo"] as const) {
      expect(search(html({ destination }))).toEqual({
        variant: "hero",
        id: "busca-ausente",
        destination,
        defaultRiotId: "Fulano#BR9",
        defaultRegion: "br1",
      });
    }
  });
});
