import { describe, expect, it } from "vitest";
import { apexLeagueSchema, leagueEntrySchema, matchSchema } from "./schemas";

const perks = {
  statPerks: { defense: 5002, flex: 5008, offense: 5005 },
  styles: [
    {
      description: "primaryStyle",
      style: 8000,
      selections: [{ perk: 8005, var1: 0, var2: 0, var3: 0 }],
    },
    {
      description: "subStyle",
      style: 8100,
      selections: [{ perk: 8126, var1: 0, var2: 0, var3: 0 }],
    },
  ],
};

const participant = {
  puuid: "puuid-1",
  teamId: 100,
  championId: 266,
  championName: "Aatrox",
  teamPosition: "TOP",
  individualPosition: "TOP",
  lane: "TOP",
  role: "SOLO",
  win: true,
  summoner1Id: 4,
  summoner2Id: 14,
  item0: 3078,
  item1: 3047,
  item2: 0,
  item3: 0,
  item4: 0,
  item5: 0,
  item6: 3340,
  perks,
};

const match = {
  metadata: { matchId: "BR1_1", dataVersion: "2", participants: ["puuid-1"] },
  info: {
    gameCreation: 1_700_000_000_000,
    gameDuration: 1800,
    gameId: 1,
    gameMode: "CLASSIC",
    gameType: "MATCHED_GAME",
    gameVersion: "16.10.123",
    mapId: 11,
    platformId: "BR1",
    queueId: 420,
    participants: [participant],
    teams: [{ teamId: 100, win: true, bans: [{ championId: 1, pickTurn: 1 }] }],
  },
};

describe("matchSchema", () => {
  it("achata item0 a item6 em items e mantém a árvore de runas", () => {
    const parsed = matchSchema.parse(match);
    const [first] = parsed.info.participants;

    expect(first?.items).toEqual([3078, 3047, 0, 0, 0, 0, 3340]);
    expect(first?.perks.styles[0]?.selections[0]?.perk).toBe(8005);
  });

  it("rejeita partida sem matchId", () => {
    const invalid = { ...match, metadata: { ...match.metadata, matchId: "" } };

    expect(matchSchema.safeParse(invalid).success).toBe(false);
  });

  it("descarta campos extras sem falhar", () => {
    expect(matchSchema.safeParse({ ...match, campoNovo: 1 }).success).toBe(true);
  });

  it("lê farm, visão, nível e as métricas de challenges", () => {
    const parsed = matchSchema.parse({
      ...match,
      info: {
        ...match.info,
        participants: [
          {
            ...participant,
            totalMinionsKilled: 180,
            neutralMinionsKilled: 12,
            visionScore: 25,
            summonerLevel: 310,
            challenges: { soloKills: 2, takedownsBeforeJungleMinionSpawn: 1, outraMetrica: 9 },
          },
        ],
      },
    });
    const [first] = parsed.info.participants;

    expect(first).toMatchObject({
      totalMinionsKilled: 180,
      neutralMinionsKilled: 12,
      visionScore: 25,
      summonerLevel: 310,
      challenges: { soloKills: 2, takedownsBeforeJungleMinionSpawn: 1 },
    });
  });

  it("aceita a partida quando as métricas opcionais vêm fora do formato", () => {
    const result = matchSchema.safeParse({
      ...match,
      info: {
        ...match.info,
        participants: [{ ...participant, visionScore: "alto", challenges: "nenhum" }],
      },
    });

    expect(result.success).toBe(true);
    expect(result.data?.info.participants[0]?.visionScore).toBeUndefined();
    expect(result.data?.info.participants[0]?.challenges).toBeUndefined();
  });
});

describe("apexLeagueSchema", () => {
  it("aceita a lista apex real, que vem sem leagueId no topo", () => {
    const result = apexLeagueSchema.safeParse({
      tier: "MASTER",
      queue: "RANKED_SOLO_5x5",
      entries: [{ puuid: "puuid-1", leaguePoints: 300, rank: "I", wins: 40, losses: 30 }],
    });

    expect(result.success).toBe(true);
  });
});

describe("leagueEntrySchema", () => {
  it("aceita entrada de elo apex, sem divisão nem puuid", () => {
    const result = leagueEntrySchema.safeParse({
      queueType: "RANKED_SOLO_5x5",
      tier: "CHALLENGER",
      leaguePoints: 1200,
      wins: 10,
      losses: 5,
    });

    expect(result.success).toBe(true);
  });

  it("rejeita elo que não existe", () => {
    const result = leagueEntrySchema.safeParse({
      queueType: "RANKED_SOLO_5x5",
      tier: "WOOD",
      leaguePoints: 0,
      wins: 0,
      losses: 0,
    });

    expect(result.success).toBe(false);
  });
});
