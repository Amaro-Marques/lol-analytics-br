import { describe, expect, it, vi } from "vitest";
import type { LeagueEntryDto, MatchDto, MatchParticipantDto } from "@lol/riot/schemas";
import {
  decodeRiotIdSegment,
  isRemake,
  kdaLabel,
  normalizeRiotId,
  parseRiotId,
  parseRiotIdInput,
  rankedSoloFrom,
  recentMatchFrom,
  topChampionsFrom,
  winRate,
  type RecentMatch,
} from "./profile";

// As funções testadas aqui não usam o cache; o mock evita carregar o runtime do Next no teste.
vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));

function league(overrides: Partial<LeagueEntryDto>): LeagueEntryDto {
  return {
    queueType: "RANKED_SOLO_5x5",
    tier: "DIAMOND",
    rank: "II",
    leaguePoints: 45,
    wins: 60,
    losses: 50,
    ...overrides,
  };
}

function participant(overrides: Partial<MatchParticipantDto>): MatchParticipantDto {
  return {
    puuid: "me",
    teamId: 100,
    championId: 266,
    championName: "Aatrox",
    teamPosition: "TOP",
    win: true,
    kills: 7,
    deaths: 2,
    assists: 9,
    ...overrides,
  } as MatchParticipantDto;
}

function match(participants: MatchParticipantDto[]): MatchDto {
  return {
    metadata: { matchId: "BR1_3000000001", dataVersion: "2", participants: [] },
    info: {
      gameCreation: 1_700_000_000_000,
      gameDuration: 1900,
      gameVersion: "16.23.1.4321",
      participants,
    },
  } as unknown as MatchDto;
}

function recent(overrides: Partial<RecentMatch>): RecentMatch {
  return {
    matchId: "BR1_1",
    championId: 1,
    championName: "Annie",
    win: false,
    kills: 1,
    deaths: 1,
    assists: 1,
    position: "MIDDLE",
    durationSeconds: 1800,
    playedAtMs: 1,
    patch: "16.23",
    ...overrides,
  };
}

describe("normalizeRiotId", () => {
  it("ignora maiúsculas, porque a Riot trata o mesmo Riot ID das duas formas", () => {
    expect(normalizeRiotId("Foo Bar", "BR1")).toEqual({ gameName: "foo bar", tagLine: "br1" });
  });
});

describe("parseRiotIdInput", () => {
  it("separa nome e tag no formato Nome#TAG", () => {
    expect(parseRiotIdInput("Foo Bar#BR1")).toEqual({ gameName: "Foo Bar", tagLine: "BR1" });
  });

  it("recusa entradas sem # ou com mais de um #", () => {
    expect(parseRiotIdInput("Foo")).toBeNull();
    expect(parseRiotIdInput("A#B#C")).toBeNull();
  });
});

describe("decodeRiotIdSegment", () => {
  it("desfaz a codificação de URL do nome com espaço", () => {
    expect(decodeRiotIdSegment("A%20Pequena%20Raposa")).toBe("A Pequena Raposa");
    expect(parseRiotId(decodeRiotIdSegment("A%20Pequena%20Raposa"), "Hina")).not.toBeNull();
  });

  it("devolve o texto original quando a codificação é inválida", () => {
    expect(decodeRiotIdSegment("%E0%A4%A")).toBe("%E0%A4%A");
  });
});

describe("parseRiotId", () => {
  it("aceita nome de 3 a 16 caracteres e tag de 3 a 5 letras ou números", () => {
    expect(parseRiotId("Abc", "BR1")).toEqual({ gameName: "Abc", tagLine: "BR1" });
    expect(parseRiotId("Doze caracteres", "ABCDE")).not.toBeNull();
  });

  it("recusa nome curto ou longo e tag fora do limite", () => {
    expect(parseRiotId("ab", "BR1")).toBeNull();
    expect(parseRiotId("x".repeat(17), "BR1")).toBeNull();
    expect(parseRiotId("Nome", "BR")).toBeNull();
    expect(parseRiotId("Nome", "BRAZIL")).toBeNull();
  });

  it("remove espaços das pontas", () => {
    expect(parseRiotId("  Nome  ", " BR1 ")).toEqual({ gameName: "Nome", tagLine: "BR1" });
  });

  it.each(["São João", "한국인", "中文名字", "اللاعب", "O.o", "a_b", "ㅤㅤㅤ"])(
    "aceita o nome %s",
    (name) => {
      expect(parseRiotId(name, "BR1")).toEqual({ gameName: name, tagLine: "BR1" });
    },
  );

  it("remove marcas de direção e recusa nome proibido", () => {
    expect(parseRiotId("\u2066Nome\u2069", "BR1")).toEqual({ gameName: "Nome", tagLine: "BR1" });
    expect(parseRiotId("Nome", "\u2066BR1\u2069")).toEqual({ gameName: "Nome", tagLine: "BR1" });
    expect(parseRiotId("No/me", "BR1")).toBeNull();
    expect(parseRiotId("Nome#x", "BR1")).toBeNull();
    expect(parseRiotId("...", "BR1")).toBeNull();
    expect(parseRiotId("No\u0001me", "BR1")).toBeNull();
  });
});

describe("rankedSoloFrom", () => {
  it("usa a entrada de solo/duo, não a de flex", () => {
    const ranked = rankedSoloFrom([
      league({ queueType: "RANKED_FLEX_SR", tier: "GOLD", rank: "I" }),
      league({ tier: "DIAMOND", rank: "II", leaguePoints: 45 }),
    ]);

    expect(ranked).toEqual({
      tier: "DIAMOND",
      division: "II",
      leaguePoints: 45,
      wins: 60,
      losses: 50,
      hotStreak: false,
      veteran: false,
      freshBlood: false,
    });
  });

  it("mantém as marcas de sequência, veterano e novo no elo", () => {
    const ranked = rankedSoloFrom([league({ hotStreak: true, veteran: true, freshBlood: false })]);

    expect(ranked).toMatchObject({ hotStreak: true, veteran: true, freshBlood: false });
  });

  it("deixa a divisão vazia em elos apex, mesmo quando a Riot envia uma", () => {
    const withoutRank = rankedSoloFrom([league({ tier: "CHALLENGER", rank: undefined })]);
    const withRank = rankedSoloFrom([league({ tier: "CHALLENGER", rank: "I" })]);

    expect(withoutRank?.division).toBeNull();
    expect(withRank?.division).toBeNull();
  });

  it("devolve null sem ranqueada solo", () => {
    expect(rankedSoloFrom([league({ queueType: "RANKED_FLEX_SR" })])).toBeNull();
    expect(rankedSoloFrom([])).toBeNull();
  });
});

describe("recentMatchFrom", () => {
  it("resume a partida do jogador e deriva o patch da versão do jogo", () => {
    const summary = recentMatchFrom(
      match([participant({}), participant({ puuid: "other" })]),
      "me",
    );

    expect(summary).toMatchObject({
      matchId: "BR1_3000000001",
      championId: 266,
      championName: "Aatrox",
      win: true,
      kills: 7,
      deaths: 2,
      assists: 9,
      position: "TOP",
      durationSeconds: 1900,
      playedAtMs: 1_700_000_000_000,
      patch: "16.23",
    });
  });

  it("devolve null quando o jogador não está na partida", () => {
    expect(recentMatchFrom(match([participant({ puuid: "other" })]), "me")).toBeNull();
  });

  it("mantém o texto antigo quando a versão do jogo é inválida", () => {
    const invalid = match([participant({})]);
    invalid.info.gameVersion = "abc.def";

    expect(recentMatchFrom(invalid, "me")?.patch).toBe("abc.def");
  });

  it("deixa K/D/A vazios quando a Riot não envia", () => {
    const summary = recentMatchFrom(
      match([participant({ kills: undefined, deaths: undefined, assists: undefined })]),
      "me",
    );

    expect(summary?.kills).toBeNull();
    expect(
      kdaLabel(summary?.kills ?? null, summary?.deaths ?? null, summary?.assists ?? null),
    ).toBe("—");
  });
});

describe("isRemake", () => {
  it("partida com menos de cinco minutos é remake", () => {
    expect(isRemake({ durationSeconds: 90 })).toBe(true);
    expect(isRemake({ durationSeconds: 299 })).toBe(true);
    expect(isRemake({ durationSeconds: 300 })).toBe(false);
  });
});

describe("topChampionsFrom", () => {
  it("ordena por jogos, depois por vitórias", () => {
    const top = topChampionsFrom([
      recent({ championId: 103, win: false }),
      recent({ championId: 266, win: true }),
      recent({ championId: 103, win: true }),
      recent({ championId: 266, win: true }),
      recent({ championId: 103, win: false }),
      recent({ championId: 1, win: true }),
      recent({ championId: 266, win: false }),
    ]);

    expect(top.map((item) => [item.championId, item.games, item.wins])).toEqual([
      [266, 3, 2],
      [103, 3, 1],
      [1, 1, 1],
    ]);
  });

  it("respeita o limite", () => {
    const matches = [1, 2, 3, 4, 5, 6].map((championId) => recent({ championId }));

    expect(topChampionsFrom(matches, 3)).toHaveLength(3);
  });
});

describe("taxa de vitória", () => {
  it("é zero sem jogos e fração com jogos", () => {
    expect(winRate(0, 0)).toBe(0);
    expect(winRate(3, 4)).toBe(0.75);
  });
});
