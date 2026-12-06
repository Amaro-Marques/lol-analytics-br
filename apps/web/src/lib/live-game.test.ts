import { afterEach, describe, expect, it, vi } from "vitest";
import type { CurrentGameInfoDto, MatchDto } from "@lol/riot/schemas";
import type { RecentMatch } from "./profile";
import {
  isLiveGameEnabled,
  isLiveStatsEnabled,
  loadRecentStats,
  summarizeStats,
  toLiveGame,
} from "./live-game";

// Os mocks evitam carregar o runtime do Next, o Redis e a chave da Riot nos testes.
const riot = vi.hoisted(() => ({ getMatchIds: vi.fn(), getMatch: vi.fn() }));

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
vi.mock("./redis", () => ({
  cached: <T>(_key: string, _ttl: number, load: () => Promise<T>) => load(),
}));
vi.mock("./riot", () => ({ getRiotClient: () => riot }));

function recentMatch(overrides: Partial<RecentMatch> = {}): RecentMatch {
  return {
    matchId: "BR1_1",
    championId: 103,
    championName: "Ahri",
    win: true,
    kills: 5,
    deaths: 2,
    assists: 7,
    position: "MIDDLE",
    durationSeconds: 1_800,
    playedAtMs: 1_000,
    patch: "16.23",
    ...overrides,
  };
}

/** Partida mínima no formato da MATCH-V5, só com os campos que o resumo lê. */
function matchFixture(matchId: string, puuid: string, kills: number): MatchDto {
  return {
    metadata: { matchId, dataVersion: "2", participants: [puuid] },
    info: {
      gameCreation: 1_000,
      gameDuration: 1_800,
      gameVersion: "16.23.1.4321",
      participants: [
        {
          puuid,
          championId: 103,
          championName: "Ahri",
          teamPosition: "MIDDLE",
          win: true,
          kills,
          deaths: 2,
          assists: 4,
        },
      ],
    },
  } as unknown as MatchDto;
}

describe("toLiveGame", () => {
  it("mantém campeão, time e Riot ID de quem não esconde a partida", () => {
    const info = {
      gameId: 7,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameStartTime: 1_000,
      gameQueueConfigId: 420,
      participants: [
        { puuid: "p1", teamId: 100, championId: 266, bot: false },
        { puuid: null, teamId: 200, championId: 39, bot: true },
      ],
    } satisfies CurrentGameInfoDto;

    expect(toLiveGame(info)).toEqual({
      gameId: 7,
      gameMode: "CLASSIC",
      queueId: 420,
      gameStartTimeMs: 1_000,
      participants: [
        { puuid: "p1", teamId: 100, championId: 266, bot: false },
        { puuid: null, teamId: 200, championId: 39, bot: true },
      ],
    });
  });

  it("trata jogador sem PUUID como oculto, sem identificá-lo", () => {
    const info = {
      gameId: 8,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameStartTime: 1_000,
      participants: [{ teamId: 100, championId: 103, bot: false }],
    } as unknown as CurrentGameInfoDto;

    expect(toLiveGame(info).participants[0]).toMatchObject({ puuid: null, bot: false });
  });
});

describe("summarizeStats", () => {
  it("sem partidas, zera os números e não inventa médias", () => {
    expect(summarizeStats([])).toEqual({
      games: 0,
      wins: 0,
      average: null,
      topChampion: null,
      mainPosition: null,
    });
  });

  it("conta vitórias, faz a média de K/M/A e escolhe campeão e posição mais jogados", () => {
    const stats = summarizeStats([
      recentMatch({ matchId: "1", championId: 103, win: true, kills: 6, deaths: 2, assists: 8 }),
      recentMatch({
        matchId: "2",
        championId: 103,
        win: false,
        kills: 2,
        deaths: 4,
        assists: 4,
        position: "MIDDLE",
      }),
      recentMatch({
        matchId: "3",
        championId: 84,
        championName: "Akali",
        win: true,
        kills: 9,
        deaths: 1,
        assists: 3,
        position: "TOP",
      }),
    ]);

    expect(stats.games).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.average?.kills).toBeCloseTo(17 / 3);
    expect(stats.average?.deaths).toBeCloseTo(7 / 3);
    expect(stats.average?.assists).toBeCloseTo(15 / 3);
    expect(stats.topChampion).toEqual({ championId: 103, championName: "Ahri", games: 2, wins: 1 });
    expect(stats.mainPosition).toBe("MIDDLE");
  });

  it("deixa de fora da média a partida em que a Riot não informou K/M/A", () => {
    const stats = summarizeStats([
      recentMatch({ matchId: "1", kills: 4, deaths: 2, assists: 6 }),
      recentMatch({ matchId: "2", kills: null, deaths: null, assists: null }),
    ]);

    expect(stats.games).toBe(2);
    expect(stats.average).toEqual({ kills: 4, deaths: 2, assists: 6 });
  });
});

describe("loadRecentStats", () => {
  afterEach(() => {
    riot.getMatchIds.mockReset();
    riot.getMatch.mockReset();
  });

  it("pede só partidas ranqueadas da fila e deixa de fora a que falha", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1", "BR1_2"]);
    riot.getMatch.mockImplementation(async ({ matchId }: { matchId: string }) => {
      if (matchId === "BR1_2") throw new Error("falhou");
      return matchFixture(matchId, "p1", 5);
    });

    const stats = await loadRecentStats("br1", "p1", 440);

    expect(riot.getMatchIds).toHaveBeenCalledWith(
      expect.objectContaining({ queue: 440, type: "ranked", count: 5 }),
    );
    expect(stats.games).toBe(1);
  });

  it("falha quando nenhuma partida carrega, para o erro não virar cache", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1"]);
    riot.getMatch.mockRejectedValue(new Error("falhou"));

    await expect(loadRecentStats("br1", "p1", 420)).rejects.toThrow();
  });

  it("jogador sem partidas ranqueadas recentes tem zero jogos", async () => {
    riot.getMatchIds.mockResolvedValue([]);

    const stats = await loadRecentStats("br1", "p1", 420);

    expect(stats.games).toBe(0);
    expect(riot.getMatch).not.toHaveBeenCalled();
  });
});

describe("isLiveGameEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("só liga com LIVE_GAME_ENABLED=true", () => {
    vi.stubEnv("LIVE_GAME_ENABLED", "true");
    expect(isLiveGameEnabled()).toBe(true);

    vi.stubEnv("LIVE_GAME_ENABLED", "false");
    expect(isLiveGameEnabled()).toBe(false);
  });

  it("fica desligada quando a variável não existe", () => {
    vi.stubEnv("LIVE_GAME_ENABLED", "");
    expect(isLiveGameEnabled()).toBe(false);
  });
});

describe("isLiveStatsEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("só liga com LIVE_GAME_STATS_ENABLED=true", () => {
    vi.stubEnv("LIVE_GAME_STATS_ENABLED", "true");
    expect(isLiveStatsEnabled()).toBe(true);

    vi.stubEnv("LIVE_GAME_STATS_ENABLED", "false");
    expect(isLiveStatsEnabled()).toBe(false);
  });

  it("fica desligada quando a variável não existe", () => {
    vi.stubEnv("LIVE_GAME_STATS_ENABLED", "");
    expect(isLiveStatsEnabled()).toBe(false);
  });
});
