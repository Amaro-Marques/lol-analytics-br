import { afterEach, describe, expect, it, vi } from "vitest";
import { RiotApiError, RiotResponseError } from "@lol/riot/errors";
import type { CurrentGameInfoDto, MatchDto } from "@lol/riot/schemas";
import {
  isLiveGameEnabled,
  isLiveStatsEnabled,
  liveMatchFactsFrom,
  loadRecentStats,
  splitRiotId,
  statsQueueFor,
  summarizeStats,
  teamsOf,
  toLiveGame,
  type LiveGame,
  type LiveMatchFacts,
  type LiveParticipant,
} from "./live-game";

// Os mocks evitam carregar o runtime do Next, o banco, o Redis e a chave da Riot nos testes.
const riot = vi.hoisted(() => ({ getMatchIds: vi.fn(), getMatch: vi.fn() }));
const cacheWrites = vi.hoisted(() => [] as string[]);

vi.mock("next/cache", () => ({ unstable_cache: <T>(fn: T) => fn }));
vi.mock("./redis", () => ({
  cached: async <T>(key: string, _ttl: number, load: () => Promise<T>) => {
    const value = await load();
    cacheWrites.push(key);
    return value;
  },
  readCache: async () => undefined,
  writeCache: async () => undefined,
}));
vi.mock("./riot", () => ({
  getLiveRiotClient: () => riot,
  getLiveBulkRiotClient: () => riot,
}));
vi.mock("./meta", () => ({ patchInUse: vi.fn(), statsForPatch: vi.fn() }));

function facts(overrides: Partial<LiveMatchFacts> = {}): LiveMatchFacts {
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
    teammates: [],
    cs: 240,
    visionScore: 30,
    killParticipation: 0.5,
    soloKills: 1,
    earlyTakedowns: 2,
    invaded: false,
    summonerLevel: 300,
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
          teamId: 100,
          championId: 103,
          championName: "Ahri",
          teamPosition: "MIDDLE",
          win: true,
          kills,
          deaths: 2,
          assists: 4,
          totalMinionsKilled: 200,
          neutralMinionsKilled: 10,
          visionScore: 24,
          summonerLevel: 321,
          challenges: { soloKills: 2, takedownsBeforeJungleMinionSpawn: 1 },
        },
        { puuid: "ally", teamId: 100, championId: 64, win: true },
        { puuid: "enemy", teamId: 200, championId: 11, win: false },
      ],
    },
  } as unknown as MatchDto;
}

describe("splitRiotId", () => {
  it("separa nome e tag pelo último #", () => {
    expect(splitRiotId("A Pequena Raposa#Hina")).toEqual({
      gameName: "A Pequena Raposa",
      tagLine: "Hina",
    });
  });

  it("devolve null sem # ou com uma das partes vazia", () => {
    expect(splitRiotId("SemTag")).toBeNull();
    expect(splitRiotId("#BR1")).toBeNull();
    expect(splitRiotId("Nome#")).toBeNull();
    expect(splitRiotId(undefined)).toBeNull();
  });
});

describe("toLiveGame", () => {
  it("mantém campeão, feitiços, runas, Riot ID e banimentos", () => {
    const info = {
      gameId: 7,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameStartTime: 1_000,
      gameQueueConfigId: 420,
      participants: [
        {
          puuid: "p1",
          teamId: 100,
          championId: 266,
          bot: false,
          riotId: "Foo#BR1",
          spell1Id: 4,
          spell2Id: 12,
          perks: { perkIds: [8010, 9111], perkStyle: 8000, perkSubStyle: 8400 },
        },
        { puuid: null, teamId: 200, championId: 39, bot: true, riotId: "Bot#BOT" },
      ],
      bannedChampions: [
        { championId: 157, teamId: 100, pickTurn: 1 },
        { championId: -1, teamId: 200, pickTurn: 6 },
      ],
    } satisfies CurrentGameInfoDto;

    expect(toLiveGame(info)).toEqual({
      gameId: 7,
      gameMode: "CLASSIC",
      queueId: 420,
      gameStartTimeMs: 1_000,
      participants: [
        {
          puuid: "p1",
          teamId: 100,
          championId: 266,
          bot: false,
          riotId: { gameName: "Foo", tagLine: "BR1" },
          spellIds: [4, 12],
          keystoneId: 8010,
          subStyleId: 8400,
        },
        {
          puuid: null,
          teamId: 200,
          championId: 39,
          bot: true,
          riotId: null,
          spellIds: [],
          keystoneId: null,
          subStyleId: null,
        },
      ],
      bans: [{ teamId: 100, championId: 157 }],
    });
  });

  it("trata jogador sem PUUID como oculto, sem identificá-lo", () => {
    const info = {
      gameId: 8,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameStartTime: 1_000,
      participants: [{ teamId: 100, championId: 103, bot: false, riotId: "Alguém#BR1" }],
    } as unknown as CurrentGameInfoDto;

    expect(toLiveGame(info).participants[0]).toMatchObject({
      puuid: null,
      bot: false,
      riotId: null,
    });
  });
});

describe("statsQueueFor", () => {
  it("usa a fila da partida quando ranqueada e a solo/duo nas outras", () => {
    expect(statsQueueFor(440)).toBe(440);
    expect(statsQueueFor(420)).toBe(420);
    expect(statsQueueFor(450)).toBe(420);
    expect(statsQueueFor(null)).toBe(420);
  });
});

describe("liveMatchFactsFrom", () => {
  it("junta farm, visão, aliados e métricas de challenges", () => {
    const result = liveMatchFactsFrom(matchFixture("BR1_9", "me", 4), "me");

    expect(result).toMatchObject({
      matchId: "BR1_9",
      teammates: ["ally"],
      cs: 210,
      visionScore: 24,
      soloKills: 2,
      invaded: true,
      summonerLevel: 321,
      killParticipation: null,
    });
  });

  it("devolve null quando o jogador não está na partida", () => {
    expect(liveMatchFactsFrom(matchFixture("BR1_9", "me", 4), "outro")).toBeNull();
  });
});

describe("summarizeStats", () => {
  it("sem partidas, zera os números e não inventa médias", () => {
    const stats = summarizeStats([]);

    expect(stats).toMatchObject({
      games: 0,
      wins: 0,
      results: [],
      average: null,
      champions: [],
      mainPosition: null,
      csPerMinute: null,
      visionPerMinute: null,
      summonerLevel: null,
    });
  });

  it("conta vitórias, faz médias e escolhe campeão e posição mais jogados", () => {
    const stats = summarizeStats([
      facts({ matchId: "1", win: true, kills: 6, deaths: 2, assists: 8, teammates: ["duo"] }),
      facts({ matchId: "2", win: false, kills: 2, deaths: 4, assists: 4, teammates: ["duo"] }),
      facts({
        matchId: "3",
        championId: 84,
        championName: "Akali",
        win: true,
        kills: 9,
        deaths: 1,
        assists: 3,
        position: "TOP",
        teammates: ["outro"],
      }),
    ]);

    expect(stats.games).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.results).toEqual([true, false, true]);
    expect(stats.average?.kills).toBeCloseTo(17 / 3);
    expect(stats.average?.deaths).toBeCloseTo(7 / 3);
    expect(stats.champions[0]).toEqual({
      championId: 103,
      championName: "Ahri",
      games: 2,
      wins: 1,
    });
    expect(stats.mainPosition).toBe("MIDDLE");
    expect(stats.mainPositionGames).toBe(2);
    expect(stats.teammates).toEqual({ duo: 2, outro: 1 });
    // 240 de farm em 30 minutos, nas três partidas.
    expect(stats.csPerMinute).toBeCloseTo(8);
    expect(stats.visionPerMinute).toBeCloseTo(1);
  });

  it("deixa remakes de fora", () => {
    const stats = summarizeStats([
      facts({ matchId: "1", durationSeconds: 200, win: false }),
      facts({ matchId: "2", win: true }),
    ]);

    expect(stats.games).toBe(1);
    expect(stats.results).toEqual([true]);
  });

  it("conta invasões só entre as partidas que trazem a métrica", () => {
    const stats = summarizeStats([
      facts({ matchId: "1", invaded: true }),
      facts({ matchId: "2", invaded: null }),
      facts({ matchId: "3", invaded: false }),
    ]);

    expect(stats.invadeGames).toBe(1);
    expect(stats.invadeSample).toBe(2);
  });

  it("deixa de fora da média a partida em que a Riot não informou K/M/A", () => {
    const stats = summarizeStats([
      facts({ matchId: "1", kills: 4, deaths: 2, assists: 6 }),
      facts({ matchId: "2", kills: null, deaths: null, assists: null }),
    ]);

    expect(stats.games).toBe(2);
    expect(stats.average).toEqual({ kills: 4, deaths: 2, assists: 6 });
  });
});

describe("loadRecentStats", () => {
  afterEach(() => {
    riot.getMatchIds.mockReset();
    riot.getMatch.mockReset();
    cacheWrites.length = 0;
  });

  it("pede só partidas ranqueadas da fila e deixa de fora o 404", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1", "BR1_2"]);
    riot.getMatch.mockImplementation(async ({ matchId }: { matchId: string }) => {
      if (matchId === "BR1_2") throw new RiotApiError(404, "/lol/match/v5/matches/BR1_2");
      return matchFixture(matchId, "p1", 5);
    });

    const stats = await loadRecentStats("br1", "p1", 440);

    expect(riot.getMatchIds).toHaveBeenCalledWith(
      expect.objectContaining({ queue: 440, type: "ranked", count: 5 }),
    );
    expect(stats.games).toBe(1);
    expect(stats.teammates).toEqual({ ally: 1 });
    expect(cacheWrites).toEqual(["live-stats:v2:br1:p1:440"]);
  });

  it("deixa de fora a partida com resposta fora do formato", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1", "BR1_2"]);
    riot.getMatch.mockImplementation(async ({ matchId }: { matchId: string }) => {
      if (matchId === "BR1_2") throw new RiotResponseError("/m", "campo ausente");
      return matchFixture(matchId, "p1", 5);
    });

    const stats = await loadRecentStats("br1", "p1", 420);
    expect(stats.games).toBe(1);
  });

  it("429 numa partida derruba as estatísticas e não grava amostra incompleta", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1", "BR1_2", "BR1_3", "BR1_4", "BR1_5"]);
    riot.getMatch.mockImplementation(async ({ matchId }: { matchId: string }) => {
      if (matchId === "BR1_1") return matchFixture(matchId, "p1", 5);
      throw new RiotApiError(429, `/lol/match/v5/matches/${matchId}`);
    });

    await expect(loadRecentStats("br1", "p1", 420)).rejects.toMatchObject({ status: 429 });
    expect(cacheWrites).toEqual([]);
  });

  it("falha quando nenhuma partida carrega, para o erro não virar cache", async () => {
    riot.getMatchIds.mockResolvedValue(["BR1_1"]);
    riot.getMatch.mockRejectedValue(new RiotApiError(503, "/m"));

    await expect(loadRecentStats("br1", "p1", 420)).rejects.toMatchObject({ status: 503 });
    expect(cacheWrites).toEqual([]);
  });

  it("jogador sem partidas ranqueadas recentes tem zero jogos", async () => {
    riot.getMatchIds.mockResolvedValue([]);

    const stats = await loadRecentStats("br1", "p1", 420);

    expect(stats.games).toBe(0);
    expect(riot.getMatch).not.toHaveBeenCalled();
  });
});

function participant(overrides: Partial<LiveParticipant>): LiveParticipant {
  return {
    puuid: "p",
    teamId: 100,
    championId: 1,
    bot: false,
    riotId: null,
    spellIds: [4, 14],
    keystoneId: null,
    subStyleId: null,
    ...overrides,
  };
}

describe("teamsOf", () => {
  const game = (gameMode: string): LiveGame => ({
    gameId: 1,
    gameMode,
    queueId: 420,
    gameStartTimeMs: 0,
    participants: [
      participant({ puuid: "r1", teamId: 200, championId: 11, spellIds: [4, 11] }),
      participant({ puuid: "b1", teamId: 100, championId: 1 }),
      participant({ puuid: "b2", teamId: 100, championId: 2, spellIds: [4, 11] }),
      participant({ puuid: "b3", teamId: 100, championId: 3, spellIds: [4, 7] }),
      participant({ puuid: "b4", teamId: 100, championId: 4, spellIds: [4, 3] }),
      participant({ puuid: "b5", teamId: 100, championId: 5, spellIds: [4, 12] }),
    ],
    bans: [
      { teamId: 100, championId: 157 },
      { teamId: 200, championId: 238 },
    ],
  });

  it("põe o time azul primeiro e ordena o time completo do topo ao suporte", () => {
    const [blue, red] = teamsOf(game("CLASSIC"), new Map());

    expect(blue?.teamId).toBe(100);
    expect(blue?.slots.map((slot) => slot.role)).toEqual([
      "TOP",
      "JUNGLE",
      "MIDDLE",
      "BOTTOM",
      "UTILITY",
    ]);
    expect(blue?.slots.map((slot) => slot.participant.puuid)).toEqual([
      "b5",
      "b2",
      "b1",
      "b3",
      "b4",
    ]);
    expect(blue?.bans).toEqual([157]);
    // Time incompleto não tem posição estimada.
    expect(red?.slots[0]?.role).toBeNull();
  });

  it("fora do modo clássico, não estima posições", () => {
    const [blue] = teamsOf(game("ARAM"), new Map());

    expect(blue?.slots.every((slot) => slot.role === null)).toBe(true);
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
