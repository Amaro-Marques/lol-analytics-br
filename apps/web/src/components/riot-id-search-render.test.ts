import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RiotIdSearch } from "./riot-id-search";

vi.mock("next/form", () => ({
  default: ({
    prefetch,
    children,
    ...props
  }: {
    readonly prefetch?: boolean;
    readonly children?: ReactNode;
  }) => createElement("form", { ...props, "data-prefetch": String(prefetch) }, children),
}));

function html(props: Partial<ComponentProps<typeof RiotIdSearch>> = {}) {
  return renderToStaticMarkup(
    createElement(RiotIdSearch, { variant: "hero", id: "busca", ...props }),
  );
}

/** O `value` das opções marcadas no `<select name="region">`. */
function selectedRegions(markup: string): string[] {
  return [...markup.matchAll(/<option value="([^"]+)" selected="">/g)].map(
    (match) => match[1] ?? "",
  );
}

function formName(markup: string): string {
  return markup.match(/<form[^>]* aria-label="([^"]+)"/)?.[1] ?? "";
}

function buttonText(markup: string): string {
  return markup.match(/<button type="submit"[^>]*>([^<]*)<\/button>/)?.[1] ?? "";
}

describe("busca por Riot ID", () => {
  // `getServedRegions` valida o env inteiro, como no boot.
  beforeEach(() => {
    vi.stubEnv("RIOT_API_KEY", "RGAPI-test-key");
    vi.stubEnv("DATABASE_URL", "postgres://lol:lol@localhost:5432/lol_analytics");
    vi.stubEnv("REDIS_URL", "redis://localhost:6379");
    vi.stubEnv("INGEST_REGIONS", "br1,euw1");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("manda o GET para /busca, sem pré-carregar", () => {
    for (const variant of ["hero", "bar"] as const) {
      const markup = html({ variant });
      expect(markup).toContain('action="/busca"');
      expect(markup).toContain('data-prefetch="false"');
      expect(markup).toContain('name="riotId"');
      expect(markup).toContain('name="region"');
    }
  });

  it("no destaque de perfil busca o invocador, com dica e sem destino", () => {
    const markup = html();
    expect(formName(markup)).toBe("Buscar invocador");
    expect(buttonText(markup)).toBe("Buscar");
    expect(markup).toContain('aria-describedby="busca-dica"');
    expect(markup).toContain('id="busca-dica"');
    expect(markup).not.toContain('name="destino"');
  });

  it("no destaque do ao vivo pede a partida", () => {
    const markup = html({ destination: "ao-vivo" });
    expect(formName(markup)).toBe("Buscar partida ao vivo");
    expect(buttonText(markup)).toBe("Ver partida");
    expect(markup).toContain('<input type="hidden" name="destino" value="ao-vivo"/>');
  });

  it("na barra tem nome próprio, campo curto, sem dica e com o select compacto", () => {
    const markup = html({ variant: "bar" });
    expect(formName(markup)).toBe("Busca rápida de invocador");
    expect(buttonText(markup)).toBe("Buscar");
    expect(markup).toContain('placeholder="Nome#BR1"');
    expect(markup).toContain("region-field");
    expect(markup).not.toContain("aria-describedby");
    expect(markup).not.toContain('name="destino"');
  });

  it("na barra do ao vivo mantém o nome e o botão curtos, e leva o destino", () => {
    const markup = html({ variant: "bar", destination: "ao-vivo" });
    expect(formName(markup)).toBe("Busca rápida de invocador");
    expect(buttonText(markup)).toBe("Buscar");
    expect(markup).toContain('<input type="hidden" name="destino" value="ao-vivo"/>');
  });

  it("devolve o que foi digitado e a região atendida que veio", () => {
    for (const variant of ["hero", "bar"] as const) {
      const markup = html({ variant, defaultRiotId: "Nome#TAG", defaultRegion: "euw1" });
      expect(markup).toContain('value="Nome#TAG"');
      expect(selectedRegions(markup)).toEqual(["euw1"]);
    }
  });

  it("com região fora das atendidas, ou inválida, cai na primeira", () => {
    for (const variant of ["hero", "bar"] as const) {
      for (const defaultRegion of ["kr", "xx", undefined]) {
        const markup = html({ variant, defaultRegion });
        expect(selectedRegions(markup), `${variant} ${defaultRegion}`).toEqual(["br1"]);
        expect(markup).not.toContain('value="kr"');
      }
    }
  });
});
