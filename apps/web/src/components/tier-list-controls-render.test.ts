import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TierListControls, TierListEmpty } from "./tier-list-controls";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    scroll,
    ...props
  }: {
    readonly href: string;
    readonly scroll?: boolean;
    readonly children?: ReactNode;
  }) => createElement("a", { href, "data-scroll": String(scroll), ...props }, children),
}));

function html(props: Partial<ComponentProps<typeof TierListControls>> = {}) {
  return renderToStaticMarkup(
    createElement(TierListControls, {
      lane: "mid",
      roleLabel: "Meio",
      q: "",
      sort: "piso",
      dir: "desc",
      resultCount: 10,
      clearHref: "/meta?lane=mid",
      ...props,
    }),
  );
}

/** Os dois formulários: busca por nome e ordenação. */
function forms(markup: string): [string, string] {
  const [search = "", sort = ""] = markup.match(/<form[\s\S]*?<\/form>/g) ?? [];
  return [search, sort];
}

/** Os campos ocultos de um formulário, como o GET os mandaria. */
function hidden(form: string): Record<string, string> {
  return Object.fromEntries(
    [...form.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"\/>/g)].map((match) => [
      match[1] ?? "",
      match[2] ?? "",
    ]),
  );
}

describe("busca e ordenação da tier list", () => {
  it("são dois formulários GET para /meta, que funcionam sem JavaScript", () => {
    for (const form of forms(html())) {
      const tag = form.match(/^<form[^>]*>/)?.[0] ?? "";
      expect(tag).toContain('method="get"');
      expect(tag).toContain('action="/meta"');
      expect(form).toContain('type="submit"');
    }
  });

  it("na ordem padrão, a busca leva só a posição", () => {
    const [search, sort] = forms(html());
    expect(hidden(search)).toEqual({ lane: "mid" });
    expect(hidden(sort)).toEqual({ lane: "mid", sortAtual: "piso" });
  });

  it("a busca mantém a ordenação fora do padrão, sem a direção padrão da coluna", () => {
    expect(hidden(forms(html({ sort: "vitorias", dir: "desc" }))[0])).toEqual({
      lane: "mid",
      sort: "vitorias",
    });
    expect(hidden(forms(html({ sort: "piso", dir: "asc" }))[0])).toEqual({
      lane: "mid",
      sort: "piso",
      dir: "asc",
    });
    expect(hidden(forms(html({ sort: "campeao", dir: "desc" }))[0])).toEqual({
      lane: "mid",
      sort: "campeao",
      dir: "desc",
    });
  });

  it("a ordenação mantém o que foi buscado", () => {
    const [search, sort] = forms(html({ q: "ah" }));
    expect(search).toContain('value="ah"');
    expect(hidden(sort)).toEqual({ lane: "mid", sortAtual: "piso", q: "ah" });
  });

  it("os selects abrem na ordem atual", () => {
    const [, sort] = forms(html({ sort: "vitorias", dir: "asc" }));
    expect(sort).toContain('<option value="vitorias" selected="">');
    expect(sort).toContain('<option value="asc" selected="">');
  });

  it("sem busca e na ordem padrão, não há aviso de resultado", () => {
    expect(html()).not.toContain('role="status"');
  });

  it("com busca e resultado, anuncia a contagem e oferece limpar", () => {
    const markup = html({ q: "ah", resultCount: 2 });
    expect(markup).toContain('role="status" aria-live="polite"');
    expect(markup).toContain('href="/meta?lane=mid" data-scroll="false"');
    expect(markup).toContain("Limpar busca");
  });

  it("com ordem fora do padrão, anuncia a ordem, sem link de limpar", () => {
    const markup = html({ sort: "vitorias" });
    expect(markup).toContain('role="status" aria-live="polite"');
    expect(markup).not.toContain("Limpar busca");
  });

  it("sem resultado, a contagem dá lugar ao estado vazio", () => {
    expect(html({ q: "zz", resultCount: 0 })).not.toContain("Limpar busca");

    const empty = renderToStaticMarkup(
      createElement(TierListEmpty, { roleLabel: "Meio", q: "zz", clearHref: "/meta?lane=mid" }),
    );
    expect(empty).toContain("<h2");
    expect(empty).toContain("zz");
    expect(empty).toContain('href="/meta?lane=mid"');
    expect(empty).toContain("Limpar busca");
  });

  it("as abas entram entre os formulários e o status", () => {
    const markup = renderToStaticMarkup(
      createElement(
        TierListControls,
        {
          lane: "mid",
          roleLabel: "Meio",
          q: "ah",
          sort: "piso",
          dir: "desc",
          resultCount: 2,
          clearHref: "/meta?lane=mid",
        },
        createElement("nav", { "data-abas": true }),
      ),
    );
    const tabs = markup.indexOf("data-abas");
    expect(tabs).toBeGreaterThan(markup.lastIndexOf("</form>"));
    expect(tabs).toBeLessThan(markup.indexOf('role="status"'));
  });
});
