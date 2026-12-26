import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Profile, RecentMatch } from "@/lib/profile";
import { topChampionsFrom } from "@/lib/profile";
import { ProfileView } from "./profile-view";

vi.mock("next/link", () => ({
  default: ({ href, children }: { readonly href: string; readonly children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

vi.mock("next/image", () => ({
  default: ({ alt }: { readonly alt?: string }) => createElement("img", { alt: alt ?? "" }),
}));

vi.mock("./profile-refresh", () => ({ ProfileRefresh: () => null }));

function match(index: number): RecentMatch {
  return {
    matchId: `BR1_${index}`,
    championId: 103,
    championName: "Ahri",
    win: true,
    kills: 1,
    deaths: 1,
    assists: 1,
    position: "MIDDLE",
    durationSeconds: 1800,
    playedAtMs: 1_798_000_000_000,
    patch: "16.23",
  };
}

function profileText(games: number): string {
  const recent = Array.from({ length: games }, (_, index) => match(index));
  const profile: Profile = {
    region: "br1",
    riotId: { gameName: "Teste", tagLine: "BR1" },
    level: 30,
    profileIconId: 1,
    ranked: null,
    flex: null,
    recent,
    topChampions: topChampionsFrom(recent),
    unavailableMatches: 0,
    fetchedAtMs: 0,
  };
  const html = renderToStaticMarkup(
    createElement(ProfileView, {
      profile,
      champions: new Map(),
      iconUrl: null,
      requested: profile.riotId,
      renderedAtMs: 0,
    }),
  );
  // O React separa textos vizinhos com comentários; a pessoa lê sem eles.
  return html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ");
}

describe("concordância da amostra no perfil", () => {
  it("sem partida, não anuncia amostra nenhuma", () => {
    const text = profileText(0);
    expect(text).toContain("Nenhuma ranqueada solo/duo recente.");
    expect(text).not.toMatch(/[Nn]as últimas|partida ranqueada/);
  });

  it("com uma partida, usa o singular nos três lugares e no leitor de tela", () => {
    const text = profileText(1);
    expect(text).toContain("Em 1 partida ranqueada solo/duo.");
    expect(text).toContain("Em 1 partida ranqueada solo/duo, sem remakes.");
    expect(text).toContain("1V 0D em 1 partida ranqueada");
    expect(text).toContain("1 partida ranqueada: vitória.");
    expect(text).not.toMatch(/[Úú]ltimas 1\b/);
  });

  it("com duas partidas, usa o plural com o número certo", () => {
    const text = profileText(2);
    expect(text).toContain("Nas últimas 2 ranqueadas solo/duo.");
    expect(text).toContain("Nas últimas 2 ranqueadas solo/duo, sem remakes.");
    expect(text).toContain("2V 0D nas últimas 2");
    expect(text).toContain("Últimas 2 ranqueadas, da mais recente: vitória, vitória.");
  });
});
