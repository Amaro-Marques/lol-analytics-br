import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MasteryEntry, PlayerStats } from "@/lib/live-game";
import {
  bothInsightsUnavailable,
  CombinedInsightsUnavailable,
  MASTERY_UNAVAILABLE,
  RECENT_MATCHES_UNAVAILABLE,
  RecentLine,
  STATS_UNAVAILABLE,
} from "./recent-line";

const stats: PlayerStats = {
  games: 2,
  wins: 1,
  results: [true, false],
  average: { kills: 4, deaths: 2, assists: 6 },
  champions: [],
  mainPosition: "MIDDLE",
  mainPositionGames: 2,
  teammates: {},
  csPerMinute: 7,
  visionPerMinute: 1,
  killParticipation: 0.5,
  soloKills: 1,
  earlyTakedowns: 1,
  invadeGames: 0,
  invadeSample: 0,
  summonerLevel: 100,
};

const mastery: MasteryEntry = { championId: 103, level: 7, points: 100_000 };

function html(props: Parameters<typeof RecentLine>[0]): string {
  return renderToStaticMarkup(createElement(RecentLine, props));
}

describe("RecentLine", () => {
  it("partidas falharam e a maestria carregou: avisa as partidas e mostra a maestria", () => {
    const markup = html({
      stats: null,
      mastery,
      statsUnavailable: true,
      masteryUnavailable: false,
    });
    expect(markup).toContain(RECENT_MATCHES_UNAVAILABLE);
    expect(markup).toContain("Maestria 7");
    expect(markup).not.toContain(MASTERY_UNAVAILABLE);
    expect(markup).not.toContain(STATS_UNAVAILABLE);
  });

  it("maestria falhou e as partidas carregaram: avisa a maestria e mostra as partidas", () => {
    const markup = html({
      stats,
      mastery: null,
      statsUnavailable: false,
      masteryUnavailable: true,
    });
    expect(markup).toContain(MASTERY_UNAVAILABLE);
    expect(markup).toContain("KDA");
    expect(markup).not.toContain(RECENT_MATCHES_UNAVAILABLE);
  });

  it("as duas falharam: o aviso conjunto continua o da tela", () => {
    expect(bothInsightsUnavailable(true, true)).toBe(true);
    expect(bothInsightsUnavailable(true, false)).toBe(false);
    expect(bothInsightsUnavailable(false, true)).toBe(false);
    const markup = renderToStaticMarkup(createElement(CombinedInsightsUnavailable));
    expect(markup).toContain("Estatísticas indisponíveis agora.");
    expect(markup).not.toContain(RECENT_MATCHES_UNAVAILABLE);
    expect(markup).not.toContain(MASTERY_UNAVAILABLE);
  });

  it("campeão sem maestria, com a lista carregada, não avisa falha", () => {
    const markup = html({
      stats,
      mastery: null,
      statsUnavailable: false,
      masteryUnavailable: false,
    });
    expect(markup).toContain("KDA");
    expect(markup).not.toContain(MASTERY_UNAVAILABLE);
    expect(markup).not.toContain(RECENT_MATCHES_UNAVAILABLE);
    expect(markup).not.toContain("Maestria");
  });
});
