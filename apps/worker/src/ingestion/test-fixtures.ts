import {
  matchSchema,
  matchTimelineSchema,
  type MatchDto,
  type MatchTimelineDto,
} from "@lol/riot/schemas";

interface MatchOverrides {
  readonly matchId?: string;
  readonly queueId?: number;
  readonly winnerTeamId?: 100 | 200;
  readonly teamPosition?: string;
  readonly gameVersion?: string;
}

/** Partida de exemplo com dois participantes, já validada pelo schema da Riot. */
export function buildMatch(overrides: MatchOverrides = {}): MatchDto {
  const winnerTeamId = overrides.winnerTeamId ?? 100;
  const loserTeamId = winnerTeamId === 100 ? 200 : 100;
  const perks = {
    statPerks: { defense: 5002, flex: 5008, offense: 5005 },
    styles: [
      {
        description: "primaryStyle",
        style: 8000,
        selections: [{ perk: 8005, var1: 0, var2: 0, var3: 0 }],
      },
    ],
  };
  const raw = {
    metadata: {
      matchId: overrides.matchId ?? "BR1_3000000001",
      dataVersion: "2",
      participants: ["p1", "p2"],
    },
    info: {
      gameCreation: 1_700_000_000_000,
      gameDuration: 1800,
      gameId: 3000000001,
      gameMode: "CLASSIC",
      gameType: "MATCHED_GAME",
      gameVersion: overrides.gameVersion ?? "16.23.841.8428",
      mapId: 11,
      platformId: "BR1",
      queueId: overrides.queueId ?? 420,
      participants: [
        {
          puuid: "p1",
          teamId: 100,
          championId: 266,
          teamPosition: overrides.teamPosition ?? "TOP",
          win: winnerTeamId === 100,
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
        },
        {
          puuid: "p2",
          teamId: 200,
          championId: 103,
          teamPosition: "",
          win: winnerTeamId === 200,
          summoner1Id: 4,
          summoner2Id: 12,
          item0: 0,
          item1: 0,
          item2: 0,
          item3: 0,
          item4: 0,
          item5: 0,
          item6: 0,
          perks,
        },
      ],
      teams: [
        { teamId: winnerTeamId, win: true, bans: [] },
        { teamId: loserTeamId, win: false, bans: [] },
      ],
    },
  };
  return matchSchema.parse(raw);
}

/**
 * Timeline de exemplo para a partida de `buildMatch` (participantes p1 e p2). Cada item é
 * `[participantId, skillSlot]` ou `[participantId, skillSlot, levelUpType]`.
 */
export function buildTimeline(
  levelUps: readonly (readonly [number, number] | readonly [number, number, string])[] = [],
  matchId = "BR1_3000000001",
): MatchTimelineDto {
  return matchTimelineSchema.parse({
    metadata: { matchId, participants: ["p1", "p2"] },
    info: {
      frames: [
        {
          events: levelUps.map(([participantId, skillSlot, levelUpType = "NORMAL"], index) => ({
            type: "SKILL_LEVEL_UP",
            timestamp: index * 1000,
            participantId,
            skillSlot,
            levelUpType,
          })),
        },
      ],
    },
  });
}
