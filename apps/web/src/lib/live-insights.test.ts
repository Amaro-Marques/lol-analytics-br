import { describe, expect, it } from "vitest";
import type { PlayerStats } from "./live-game";
import {
  averageRank,
  damageProfile,
  playerTags,
  rankScore,
  streakOf,
  winRateTone,
  type TagInput,
} from "./live-insights";
import type { RankedSummary } from "./profile";

function stats(overrides: Partial<PlayerStats> = {}): PlayerStats {
  return {
    games: 5,
    wins: 3,
    results: [true, false, true, false, true],
    average: { kills: 5, deaths: 5, assists: 5 },
    champions: [],
    mainPosition: null,
    mainPositionGames: 0,
    teammates: {},
    csPerMinute: 6.5,
    visionPerMinute: 0.9,
    killParticipation: 0.5,
    soloKills: 0.5,
    earlyTakedowns: 1,
    invadeGames: 0,
    invadeSample: 5,
    summonerLevel: 300,
    ...overrides,
  };
}

function ranked(overrides: Partial<RankedSummary> = {}): RankedSummary {
  return {
    tier: "GOLD",
    division: "II",
    leaguePoints: 50,
    wins: 50,
    losses: 50,
    hotStreak: false,
    veteran: false,
    freshBlood: false,
    ...overrides,
  };
}

const NAMES: Record<number, string> = { 103: "Ahri", 84: "Akali", 157: "Yasuo" };

function input(overrides: Partial<TagInput> = {}): TagInput {
  return {
    championId: 103,
    role: "MIDDLE",
    ranked: ranked(),
    stats: stats(),
    masteries: [{ championId: 103, level: 5, points: 40_000 }],
    allies: [],
    bannedChampionIds: [],
    championName: (id) => NAMES[id] ?? `Campeão ${id}`,
    ...overrides,
  };
}

function ids(value: TagInput): string[] {
  return playerTags(value).map((tag) => tag.id);
}

describe("streakOf", () => {
  it("conta resultados iguais a partir do mais recente", () => {
    expect(streakOf([false, false, false, true])).toEqual({ win: false, length: 3 });
    expect(streakOf([true, false])).toEqual({ win: true, length: 1 });
    expect(streakOf([])).toBeNull();
  });
});

describe("playerTags", () => {
  it("jogador comum, sem nada que se destaque, não ganha marca", () => {
    expect(ids(input())).toEqual(["main"]);
  });

  it("marca duo com o aliado que aparece em duas ou mais partidas no mesmo time", () => {
    const tags = playerTags(
      input({
        stats: stats({ teammates: { duo: 3, outro: 1 } }),
        allies: [
          { puuid: "duo", name: "Parceiro" },
          { puuid: "outro", name: "Desconhecido" },
        ],
      }),
    );

    expect(tags[0]).toMatchObject({ label: "Duo com Parceiro", tone: "neutral" });
    expect(tags.some((tag) => tag.label.includes("Desconhecido"))).toBe(false);
  });

  it("com mais de um parceiro, junta tudo em uma marca de grupo", () => {
    const tags = playerTags(
      input({
        stats: stats({ teammates: { a: 5, b: 4, c: 2 } }),
        allies: [
          { puuid: "a", name: "Ana" },
          { puuid: "b", name: "Bia" },
          { puuid: "c", name: "Caio" },
        ],
      }),
    );

    expect(tags.filter((tag) => tag.id === "duo")).toHaveLength(0);
    expect(tags[0]).toMatchObject({
      id: "party",
      label: "Grupo de 4",
      detail: "Jogou no mesmo time de Ana, Bia e Caio em partidas recentes.",
    });
  });

  it("sequência de três vitórias é boa e de três derrotas é ruim", () => {
    const wins = playerTags(input({ stats: stats({ results: [true, true, true, false] }) }));
    const losses = playerTags(input({ stats: stats({ results: [false, false, false, false] }) }));

    expect(wins).toContainEqual(expect.objectContaining({ id: "win-streak", tone: "good" }));
    expect(losses).toContainEqual(
      expect.objectContaining({ id: "loss-streak", label: "4 derrotas seguidas", tone: "bad" }),
    );
  });

  it("sem histórico, usa a marca de sequência da Riot", () => {
    expect(ids(input({ stats: null, ranked: ranked({ hotStreak: true }) }))).toContain(
      "hot-streak",
    );
  });

  it("main é o campeão com mais maestria ou com três partidas recentes", () => {
    expect(
      ids(
        input({
          masteries: [
            { championId: 84, level: 10, points: 200_000 },
            { championId: 103, level: 5, points: 40_000 },
          ],
          stats: stats({
            champions: [{ championId: 103, championName: "Ahri", games: 3, wins: 2 }],
          }),
        }),
      ),
    ).toContain("main");
  });

  it("campeão sem maestria é primeira vez; com pouca maestria, pouca experiência", () => {
    const first = input({ masteries: [{ championId: 84, level: 10, points: 200_000 }] });
    const low = input({
      masteries: [
        { championId: 84, level: 10, points: 200_000 },
        { championId: 103, level: 1, points: 900 },
      ],
    });

    expect(ids(first)).toContain("first-time");
    expect(ids(low)).toContain("low-mastery");
  });

  it("sem maestria carregada, não marca experiência no campeão", () => {
    expect(ids(input({ masteries: null }))).toEqual([]);
  });

  it("autofill quando a posição estimada difere da principal", () => {
    const tags = playerTags(
      input({ role: "UTILITY", stats: stats({ mainPosition: "MIDDLE", mainPositionGames: 4 }) }),
    );

    expect(tags).toContainEqual(expect.objectContaining({ id: "autofill", tone: "bad" }));
  });

  it("na posição principal é bom; posição sem maioria não marca nada", () => {
    expect(
      ids(input({ stats: stats({ mainPosition: "MIDDLE", mainPositionGames: 3 }) })),
    ).toContain("main-role");
    const split = ids(input({ stats: stats({ mainPosition: "TOP", mainPositionGames: 2 }) }));
    expect(split).not.toContain("autofill");
    expect(split).not.toContain("main-role");
  });

  it("marca invasor, agressivo, farm, visão, mortes e participação", () => {
    const tags = ids(
      input({
        stats: stats({
          invadeGames: 2,
          invadeSample: 5,
          soloKills: 2,
          csPerMinute: 8.4,
          visionPerMinute: 1.5,
          average: { kills: 8, deaths: 2, assists: 6 },
          killParticipation: 0.7,
        }),
      }),
    );

    expect(tags).toEqual(
      expect.arrayContaining([
        "invader",
        "aggressive",
        "high-cs",
        "good-vision",
        "low-deaths",
        "team-player",
      ]),
    );
  });

  it("suporte não leva marca de farm baixo, e a visão usa a régua de suporte", () => {
    const tags = ids(
      input({ stats: stats({ mainPosition: "UTILITY", csPerMinute: 1.2, visionPerMinute: 1.3 }) }),
    );

    expect(tags).not.toContain("low-cs");
    expect(tags).toContain("poor-vision");
  });

  it("menos de três partidas recentes não gera marcas de estilo", () => {
    const tags = ids(
      input({ stats: stats({ games: 2, results: [true, true], soloKills: 3, csPerMinute: 9 }) }),
    );

    expect(tags).not.toContain("aggressive");
    expect(tags).not.toContain("high-cs");
  });

  it("marca conta nova, veterano, novo no elo e main banido", () => {
    const tags = ids(
      input({
        stats: stats({ summonerLevel: 32 }),
        ranked: ranked({ veteran: true, freshBlood: true }),
        masteries: [
          { championId: 157, level: 20, points: 500_000 },
          { championId: 103, level: 5, points: 40_000 },
        ],
        bannedChampionIds: [157],
      }),
    );

    expect(tags).toEqual(
      expect.arrayContaining(["new-account", "veteran", "fresh-blood", "main-banned"]),
    );
  });
});

describe("winRateTone", () => {
  it("verde a partir de 53%, vermelho abaixo de 47%, neutro com poucos jogos", () => {
    expect(winRateTone(60, 100)).toBe("good");
    expect(winRateTone(40, 100)).toBe("bad");
    expect(winRateTone(50, 100)).toBe("neutral");
    expect(winRateTone(9, 9)).toBe("neutral");
  });
});

describe("rankScore e averageRank", () => {
  it("põe os elos em degraus", () => {
    expect(rankScore({ tier: "IRON", division: "IV" })).toBe(0);
    expect(rankScore({ tier: "DIAMOND", division: "I" })).toBe(27);
    expect(rankScore({ tier: "CHALLENGER", division: null })).toBe(30);
    expect(rankScore({ tier: "WOOD", division: null })).toBeNull();
  });

  it("faz a média só de quem tem elo", () => {
    const result = averageRank([
      { tier: "GOLD", division: "IV" },
      { tier: "GOLD", division: "II" },
      null,
    ]);

    expect(result).toEqual({ elo: { tier: "GOLD", division: "III" }, players: 2 });
    expect(averageRank([null])).toBeNull();
  });

  it("média acima de Diamante I vira elo apex", () => {
    expect(
      averageRank([
        { tier: "MASTER", division: null },
        { tier: "GRANDMASTER", division: null },
      ])?.elo,
    ).toEqual({ tier: "GRANDMASTER", division: null });
  });
});

describe("damageProfile", () => {
  it("divide o dano estimado entre físico e mágico", () => {
    const profile = damageProfile([{ attack: 9, magic: 1 }, { attack: 1, magic: 9 }, undefined]);

    expect(profile).toEqual({ physical: 0.5, magic: 0.5 });
    expect(damageProfile([])).toBeNull();
  });
});
