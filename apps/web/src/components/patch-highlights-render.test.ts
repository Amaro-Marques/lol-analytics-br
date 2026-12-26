import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PatchHighlights, PatchHighlightsLoading } from "./patch-highlights";

vi.mock("next/link", () => ({
  default: ({ href, children }: { readonly href: string; readonly children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

// Mostra só o que importa para a carga: de onde vem, quando e com que prioridade.
vi.mock("next/image", () => ({
  default: (props: {
    readonly src: string;
    readonly loading?: string;
    readonly fetchPriority?: string;
  }) =>
    createElement("img", {
      "data-src": props.src,
      "data-loading": props.loading,
      "data-priority": props.fetchPriority,
    }),
}));

vi.mock("@/lib/meta", () => ({
  patchInUse: async () => ({ patch: "16.23", pending: null }),
  statsForPatch: async () =>
    ["TOP", "MIDDLE", "UTILITY"].map((role, index) => ({
      role,
      championId: index + 1,
      games: 400,
      wins: 220,
      winRate: 0.55,
      pickRate: 0.12,
      wilsonLower: 0.5,
    })),
}));

vi.mock("@/lib/ddragon", () => ({
  loadChampionIndex: async () =>
    new Map(
      [1, 2, 3].map((id) => [id, { name: `C${id}`, ddragonId: `C${id}`, splash: `splash-${id}` }]),
    ),
}));

describe("carga das artes da home", () => {
  it("adianta só a arte do primeiro cartão", async () => {
    const html = renderToStaticMarkup(await PatchHighlights());
    const splashes = html.match(/<img data-src="splash-\d"[^>]*>/g) ?? [];

    expect(splashes).toHaveLength(3);
    expect(splashes[0]).toContain('data-loading="eager" data-priority="high"');
    for (const other of splashes.slice(1)) {
      expect(other).toContain('data-loading="lazy" data-priority="auto"');
    }
  });
});

describe("grade dos destaques em 2 colunas", () => {
  const items = (html: string) => html.match(/<li[^>]*>/g) ?? [];

  it("alarga só o primeiro cartão, no esqueleto e na lista ímpar", async () => {
    for (const html of [
      renderToStaticMarkup(PatchHighlightsLoading()),
      renderToStaticMarkup(await PatchHighlights()),
    ]) {
      const [first, ...others] = items(html);
      expect(first).toContain("sm:col-span-2 lg:col-span-1");
      for (const other of others) expect(other).not.toContain("col-span");
    }
  });
});
