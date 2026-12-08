import { describe, expect, it } from "vitest";
import type { RankedSummary, RecentMatch } from "./profile";
import { profileSummary, profileTags } from "./profile-insights";

function match(overrides: Partial<RecentMatch>): RecentMatch {
  return {
    matchId: "BR1_1",
    championId: 86,
    championName: "Garen",
    win: true,
    kills: 5,
    deaths: 2,
    assists: 5,
    position: "TOP",
    durationSeconds: 1800,
    playedAtMs: 0,
    patch: "16.23",
    ...overrides,
  };
}

const ranked: RankedSummary = {
  tier: "DIAMOND",
  division: "II",
  leaguePoints: 40,
  wins: 60,
  losses: 50,
  hotStreak: false,
  veteran: false,
  freshBlood: false,
};

const name = (id: number) => (id === 86 ? "Garen" : `Campeão ${id}`);

describe("profileSummary", () => {
  it("resume placar, KDA e posições, sem os remakes", () => {
    const summary = profileSummary([
      match({ win: true, kills: 10, deaths: 2, assists: 4 }),
      match({ win: false, kills: 2, deaths: 6, assists: 2, position: "JUNGLE" }),
      match({ win: false, durationSeconds: 200, kills: 0, deaths: 0, assists: 0 }),
    ]);

    expect(summary).toMatchObject({ games: 2, wins: 1, results: [true, false] });
    expect(summary.average).toEqual({ kills: 6, deaths: 4, assists: 3 });
    expect(summary.kda).toBe(18 / 8);
    expect(summary.positions).toEqual([
      { position: "JUNGLE", games: 1 },
      { position: "TOP", games: 1 },
    ]);
  });

  it("sem partidas, fica sem médias", () => {
    expect(profileSummary([])).toMatchObject({ games: 0, average: null, kda: null });
  });
});

describe("profileTags", () => {
  const ids = (tags: { id: string }[]) => tags.map((tag) => tag.id);

  it("marca sequência, boa fase, main, posição e KDA alto", () => {
    const recent = [
      ...Array.from({ length: 8 }, (_, index) => match({ matchId: `W${index}`, win: true })),
      ...Array.from({ length: 4 }, (_, index) => match({ matchId: `L${index}`, win: false })),
    ];
    const summary = profileSummary(recent);

    const tags = profileTags(
      {
        ranked,
        level: 300,
        topChampions: [{ championId: 86, championName: "Garen", games: 12, wins: 8 }],
      },
      summary,
      name,
    );

    expect(ids(tags)).toEqual([
      "win-streak",
      "good-form",
      "main-champion",
      "main-position",
      "high-kda",
    ]);
    expect(tags.find((tag) => tag.id === "main-champion")?.label).toBe("Main Garen");
  });

  it("marca derrotas seguidas, fase difícil, várias posições e KDA baixo", () => {
    const positions = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"];
    const recent = Array.from({ length: 10 }, (_, index) =>
      match({
        matchId: `M${index}`,
        win: index >= 7,
        championId: 100 + index,
        position: positions[index % positions.length] ?? null,
        kills: 1,
        deaths: 8,
        assists: 3,
      }),
    );

    const tags = profileTags(
      { ranked, level: 300, topChampions: [] },
      profileSummary(recent),
      name,
    );

    expect(ids(tags)).toEqual(["loss-streak", "bad-form", "flex-positions", "low-kda"]);
  });

  it("usa as marcas da Riot no elo e marca conta nova", () => {
    const tags = profileTags(
      { ranked: { ...ranked, hotStreak: true, veteran: true }, level: 30, topChampions: [] },
      profileSummary([]),
      name,
    );

    expect(ids(tags)).toEqual(["hot-streak", "new-account", "veteran"]);
  });
});
