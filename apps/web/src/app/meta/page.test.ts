import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import MetaPage from "./page";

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

vi.mock("@/lib/regions", () => ({
  getDefaultRegion: () => "br1",
}));

vi.mock("@/lib/meta", () => ({
  patchInUse: async () => ({ patch: "16.23", pending: null }),
  statsForPatch: async () => [
    {
      role: "MIDDLE",
      championId: 103,
      games: 400,
      wins: 220,
      winRate: 0.55,
      pickRate: 0.12,
      wilsonLower: 0.5,
    },
  ],
}));

vi.mock("@/lib/ddragon", () => ({
  loadChampionIndex: async () =>
    new Map([
      [
        103,
        {
          ddragonId: "Ahri",
          name: "Ahri",
          title: "",
          icon: "",
          splash: "",
          tags: [],
          attack: 0,
          magic: 0,
        },
      ],
    ]),
}));

describe("tier list sem JavaScript", () => {
  it("coloca a tabela no HTML, sem o esqueleto de um Suspense", async () => {
    const element = await MetaPage({ searchParams: Promise.resolve({ lane: "mid" }) });

    expect(element.type).toBe("main");
    const html = renderToStaticMarkup(element);
    expect(html).toContain("Buscar campeão");
    expect(html).toContain("Ahri");
    expect(html).toContain('aria-sort="descending"');
    expect(html).not.toContain("Carregando a tier list");
    expect(html).not.toMatch(/<div[^>]*\shidden(?:=|>|\s)/);
  });
});
