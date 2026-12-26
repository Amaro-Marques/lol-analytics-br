import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TieredRow } from "@/lib/meta-view";
import type { SortDir, TierSort } from "@/lib/tier-list-params";
import { TierListControls } from "./tier-list-controls";
import { TierTable } from "./tier-table";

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

vi.mock("next/image", () => ({
  default: ({ alt }: { readonly alt?: string }) => createElement("img", { alt: alt ?? "" }),
}));

function row(overrides: Partial<TieredRow>): TieredRow {
  return {
    role: "MIDDLE",
    championId: 1,
    games: 200,
    wins: 100,
    winRate: 0.5,
    pickRate: 0.1,
    wilsonLower: 0.45,
    rank: 1,
    tier: "A",
    ...overrides,
  };
}

function tableHtml(sort: TierSort, dir: SortDir) {
  return renderToStaticMarkup(
    createElement(TierTable, {
      role: "MIDDLE",
      roleLabel: "Meio",
      rows: [row({}), row({ championId: 2, rank: null, tier: null, wilsonLower: null, games: 20 })],
      champions: new Map(),
      minSampleGames: 100,
      sort,
      dir,
      q: "",
      hrefFor: () => "/meta?lane=mid",
    }),
  );
}

describe("HTML da tier list", () => {
  it("marca a coluna ativa com aria-sort e as outras ordenáveis com none", () => {
    const asc = tableHtml("vitorias", "asc");
    expect(asc).toContain('aria-sort="ascending"');
    expect(asc.match(/aria-sort="none"/g)).toHaveLength(4);
    expect(asc).not.toContain('aria-sort="descending"');

    const desc = tableHtml("piso", "desc");
    expect(desc).toContain('aria-sort="descending"');
    expect(desc.match(/aria-sort="none"/g)).toHaveLength(4);
    expect(desc).not.toContain('aria-sort="ascending"');
  });

  it("repete o piso junto das vitórias, abaixo de lg, só quando a ordem é a dele", () => {
    const repeated = /<span class="[^"]*lg:hidden[^"]*">Piso /g;
    // Só a linha com amostra tem piso para mostrar.
    expect(tableHtml("piso", "desc").match(repeated)).toHaveLength(1);
    expect(tableHtml("piso", "asc").match(repeated)).toHaveLength(1);
    expect(tableHtml("vitorias", "desc")).not.toMatch(repeated);
    expect(tableHtml("campeao", "asc")).not.toMatch(repeated);
  });

  it("usa 16px no campo de busca abaixo de sm, para o iOS não dar zoom", () => {
    const html = renderToStaticMarkup(
      createElement(TierListControls, {
        lane: "mid",
        roleLabel: "Meio",
        q: "",
        sort: "piso",
        dir: "desc",
        resultCount: 1,
        clearHref: "/meta?lane=mid",
      }),
    );
    const input = html.match(/<input id="tier-busca"[^>]*>/)?.[0] ?? "";
    expect(input).toContain("text-base");
    expect(input).toContain("sm:text-sm");
  });
});
