import type { LeagueEntryDto } from "@lol/riot/schemas";
import { RiotApiError } from "@lol/riot/errors";
import { createTestDatabase, createTestDatabaseWithQueries } from "@lol/db/testing";
import {
  type Database,
  findExistingMatchIds,
  getLastFetchedAt,
  markFetched,
  MATCH_IDS_KIND,
  saveMatch,
} from "@lol/db/ingestion";
import { describe, expect, it } from "vitest";
import { DEFAULT_INGEST_CONFIG } from "../config";
import type { IngestJob } from "./jobs";
import {
  expandStoredMatches,
  type HandlerDeps,
  handleMatch,
  handleMatchIds,
  handleSeed,
  type IngestRiot,
  tiersFrom,
} from "./handlers";
import { mapMatch } from "./map-match";
import { buildMatch, buildTimeline } from "./test-fixtures";
import { players, playerRanks, matches, matchParticipants } from "@lol/db/schema";

const HOUR_MS = 60 * 60 * 1000;
const config = { ...DEFAULT_INGEST_CONFIG, seedPagesPerDivision: 2 };

const unexpected = async (): Promise<never> => {
  throw new Error("chamada à Riot não esperada neste teste");
};

function entry(puuid: string, leaguePoints: number, wins: number, losses: number): LeagueEntryDto {
  return {
    queueType: "RANKED_SOLO_5x5",
    tier: "DIAMOND",
    rank: "I",
    leaguePoints,
    wins,
    losses,
    puuid,
  };
}

interface Harness {
  readonly deps: HandlerDeps;
  readonly db: Database;
  readonly jobs: IngestJob[];
  readonly clock: { current: Date };
}

async function harness(riot: Partial<IngestRiot>, minTier: HandlerDeps["minTier"] = "DIAMOND") {
  const db = await createTestDatabase();
  const jobs: IngestJob[] = [];
  const clock = { current: new Date("2026-12-05T12:00:00Z") };
  const deps: HandlerDeps = {
    db,
    riot: {
      getLeagueEntries: unexpected,
      getApexLeague: unexpected,
      getMatchIds: unexpected,
      getMatch: unexpected,
      getMatchTimeline: async () => buildTimeline(),
      ...riot,
    } as IngestRiot,
    enqueue: async (job) => {
      jobs.push(job);
    },
    enqueueMany: async (batch) => {
      jobs.push(...batch);
    },
    config,
    minTier,
    now: () => clock.current,
    itemGroups: async () => null,
    regions: new Set(["br1"]),
    log: { warn: () => undefined },
  };
  return { deps, db, jobs, clock } satisfies Harness;
}

describe("tiersFrom", () => {
  it("inclui o elo mínimo e os acima dele", () => {
    expect(tiersFrom("DIAMOND")).toEqual(["DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER"]);
  });
});

describe("handleSeed", () => {
  it("semeia a ladder e as listas apex e enfileira a coleta de cada jogador", async () => {
    const { deps, db, jobs } = await harness({
      getLeagueEntries: async ({ division, page }) =>
        division === "I" && page === 1
          ? [
              entry("s1", 50, 100, 90),
              // Entrada sem puuid: contada e ignorada.
              {
                queueType: "RANKED_SOLO_5x5",
                tier: "DIAMOND",
                rank: "I",
                leaguePoints: 10,
                wins: 1,
                losses: 2,
              },
            ]
          : [],
      getApexLeague: async ({ tier }) => ({
        leagueId: "league",
        tier: tier as "MASTER" | "GRANDMASTER" | "CHALLENGER",
        queue: "RANKED_SOLO_5x5",
        entries:
          tier === "MASTER" ? [{ puuid: "s2", leaguePoints: 1500, wins: 10, losses: 5 }] : [],
      }),
    });

    const result = await handleSeed(deps, "br1");

    expect(result).toEqual({ players: 2, withoutPuuid: 1 });
    const rows = await db.select().from(players);
    expect(rows.map((row) => row.puuid).sort()).toEqual(["s1", "s2"]);
    expect(rows.every((row) => row.discoveredDepth === 0)).toBe(true);
    const ranks = await db.select().from(playerRanks);
    expect(ranks.find((row) => row.puuid === "s1")).toMatchObject({
      tier: "DIAMOND",
      division: "I",
    });
    expect(ranks.find((row) => row.puuid === "s2")).toMatchObject({
      tier: "MASTER",
      division: null,
    });
    expect(jobs).toEqual([
      { name: "match-ids", data: { region: "br1", puuid: "s1", depth: 0 } },
      { name: "match-ids", data: { region: "br1", puuid: "s2", depth: 0 } },
    ]);
  });
});

describe("handleMatchIds", () => {
  const matchRow = {
    matchId: "BR1_1",
    region: "br1",
    queueId: 420,
    patch: "16.23",
    gameVersion: "16.23.1",
    durationSeconds: 1800,
    startedAt: new Date("2026-12-01T00:00:00Z"),
    winnerTeamId: 100,
  };

  it("enfileira só as partidas que ainda não estão gravadas", async () => {
    const calls: unknown[] = [];
    const { deps, db, jobs } = await harness({
      getMatchIds: async (args) => {
        calls.push(args);
        return ["BR1_1", "BR1_2"];
      },
    });
    await saveMatch(db, matchRow, []);

    const result = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });

    expect(result).toEqual({ status: "queued", found: 2, queued: 1 });
    expect(jobs).toEqual([{ name: "match", data: { region: "br1", matchId: "BR1_2", depth: 0 } }]);
    expect(calls[0]).toMatchObject({ queue: 420, type: "ranked", priority: "ingest" });
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0")).toEqual(deps.now());
  });

  it("reexpande participantes de partida já gravada no nível mais raso, sem buscar o detalhe", async () => {
    const riotCalls: string[] = [];
    const { deps, db, jobs } = await harness({
      getMatchIds: async () => {
        riotCalls.push("ids");
        return ["BR1_3000000001"];
      },
      getMatch: async () => {
        riotCalls.push("match");
        return buildMatch();
      },
    });
    const mapped = mapMatch(buildMatch(), "br1");
    if (!mapped.ok) throw new Error(mapped.reason);
    await saveMatch(db, mapped.value.match, mapped.value.participants);

    const result = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });

    expect(result).toEqual({ status: "queued", found: 1, queued: 0 });
    expect(riotCalls).toEqual(["ids"]);
    expect(jobs).toEqual([
      { name: "match-ids", data: { region: "br1", puuid: "p1", depth: 1 } },
      { name: "match-ids", data: { region: "br1", puuid: "p2", depth: 1 } },
    ]);
  });

  it("não enfileira de novo o participante que já está fresco na profundidade filha", async () => {
    const { deps, db, jobs } = await harness({
      getMatchIds: async () => ["BR1_3000000001"],
      getMatch: unexpected,
    });
    const mapped = mapMatch(buildMatch(), "br1");
    if (!mapped.ok) throw new Error(mapped.reason);
    await saveMatch(db, mapped.value.match, mapped.value.participants);
    await markFetched(db, "br1", MATCH_IDS_KIND, "p1|1", deps.now());

    await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });

    expect(jobs).toEqual([{ name: "match-ids", data: { region: "br1", puuid: "p2", depth: 1 } }]);
  });

  it("não reexpande partida já gravada quando a profundidade filha passaria do limite", async () => {
    const riotCalls: string[] = [];
    const { deps, db, jobs } = await harness({
      getMatchIds: async () => {
        riotCalls.push("ids");
        return ["BR1_3000000001", "BR1_NEW"];
      },
      getMatch: async () => {
        riotCalls.push("match");
        return buildMatch();
      },
    });
    const mapped = mapMatch(buildMatch(), "br1");
    if (!mapped.ok) throw new Error(mapped.reason);
    await saveMatch(db, mapped.value.match, mapped.value.participants);

    const result = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 1 });

    expect(result).toEqual({ status: "queued", found: 2, queued: 1 });
    expect(riotCalls).toEqual(["ids"]);
    expect(jobs).toEqual([
      { name: "match", data: { region: "br1", matchId: "BR1_NEW", depth: 1 } },
    ]);
  });

  it("só grava o marco depois que a fila aceita as partidas", async () => {
    const { deps, db, jobs } = await harness({
      getMatchIds: async () => ["BR1_2", "BR1_3"],
    });
    const markedDuringEnqueue: Array<Date | null> = [];
    const ordering: HandlerDeps = {
      ...deps,
      enqueueMany: async (batch) => {
        markedDuringEnqueue.push(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0"));
        jobs.push(...batch);
      },
    };

    const result = await handleMatchIds(ordering, { region: "br1", puuid: "s1", depth: 0 });

    expect(result).toEqual({ status: "queued", found: 2, queued: 2 });
    expect(markedDuringEnqueue).toEqual([null]);
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0")).toEqual(deps.now());
  });

  it("não grava o marco quando o enfileiramento falha", async () => {
    const { deps, db, jobs } = await harness({
      getMatchIds: async () => ["BR1_2", "BR1_3"],
    });
    const failing: HandlerDeps = {
      ...deps,
      enqueueMany: async () => {
        throw new Error("fila recusou o job");
      },
    };

    await expect(handleMatchIds(failing, { region: "br1", puuid: "s1", depth: 0 })).rejects.toThrow(
      "fila recusou o job",
    );
    expect(jobs).toHaveLength(0);
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0")).toBeNull();
  });

  it("não repete a busca antes do intervalo de atualização", async () => {
    const calls: unknown[] = [];
    const { deps, clock } = await harness({
      getMatchIds: async (args) => {
        calls.push(args);
        return [];
      },
    });

    await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });
    const again = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });
    expect(again).toEqual({ status: "fresh" });
    expect(calls).toHaveLength(1);

    clock.current = new Date(clock.current.getTime() + 7 * HOUR_MS);
    await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });
    expect(calls).toHaveLength(2);
  });

  it("não deixa outra profundidade fresca e não busca a mesma profundidade de novo", async () => {
    const calls: number[] = [];
    const { deps, db } = await harness({
      getMatchIds: async () => {
        calls.push(calls.length);
        return [];
      },
    });

    await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });
    const deeper = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 1 });
    const again = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });

    expect(deeper).toEqual({ status: "queued", found: 0, queued: 0 });
    expect(again).toEqual({ status: "fresh" });
    expect(calls).toHaveLength(2);
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0")).toEqual(deps.now());
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|1")).toEqual(deps.now());
  });

  it("não reaproveita o marco antigo gravado só com o puuid", async () => {
    let calls = 0;
    const { deps, db } = await harness({
      getMatchIds: async () => {
        calls += 1;
        return [];
      },
    });
    await markFetched(db, "br1", MATCH_IDS_KIND, "s1", deps.now());

    const result = await handleMatchIds(deps, { region: "br1", puuid: "s1", depth: 0 });

    expect(result).toEqual({ status: "queued", found: 0, queued: 0 });
    expect(calls).toBe(1);
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1")).toEqual(deps.now());
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "s1|0")).toEqual(deps.now());
  });

  it("não expande jogadores acima da profundidade máxima", async () => {
    const { deps } = await harness({});

    const result = await handleMatchIds(deps, { region: "br1", puuid: "s9", depth: 2 });

    expect(result).toEqual({ status: "too-deep" });
  });
});

describe("handleMatch", () => {
  it("grava a partida, marca os participantes como descobertos e expande os de profundidade 1", async () => {
    let fetches = 0;
    const { deps, db, jobs } = await harness({
      getMatch: async () => {
        fetches += 1;
        return buildMatch();
      },
    });

    const first = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 0 });
    const second = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 0 });

    expect(first).toEqual({ status: "saved", participants: 2, expanded: true });
    expect(second).toEqual({ status: "exists" });
    expect(fetches).toBe(1);
    expect(await db.select().from(matches)).toHaveLength(1);
    expect(await db.select().from(matchParticipants)).toHaveLength(2);
    const rows = await db.select().from(players);
    expect(rows.every((row) => row.discoveredDepth === 1)).toBe(true);
    // A segunda passagem também enfileira: a fila real deduplica pelo jobId.
    expect(jobs).toEqual([
      { name: "match-ids", data: { region: "br1", puuid: "p1", depth: 1 } },
      { name: "match-ids", data: { region: "br1", puuid: "p2", depth: 1 } },
      { name: "match-ids", data: { region: "br1", puuid: "p1", depth: 1 } },
      { name: "match-ids", data: { region: "br1", puuid: "p2", depth: 1 } },
    ]);
  });

  it("expande os participantes de uma partida que já está no banco, sem buscar a Riot de novo", async () => {
    const { deps, db, jobs } = await harness({
      getMatch: unexpected,
      getMatchTimeline: unexpected,
    });
    const mapped = mapMatch(buildMatch(), "br1");
    if (!mapped.ok) throw new Error(mapped.reason);
    await saveMatch(db, mapped.value.match, mapped.value.participants);

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 0 });

    expect(result).toEqual({ status: "exists" });
    expect(jobs).toEqual([
      { name: "match-ids", data: { region: "br1", puuid: "p1", depth: 1 } },
      { name: "match-ids", data: { region: "br1", puuid: "p2", depth: 1 } },
    ]);
  });

  it("não expande uma partida já gravada quando os participantes passariam da profundidade máxima", async () => {
    const { deps, db, jobs } = await harness({ getMatch: unexpected });
    const mapped = mapMatch(buildMatch(), "br1");
    if (!mapped.ok) throw new Error(mapped.reason);
    await saveMatch(db, mapped.value.match, mapped.value.participants);

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 1 });

    expect(result).toEqual({ status: "exists" });
    expect(jobs).toHaveLength(0);
  });

  it("não expande partidas de profundidade 1, porque os participantes ficariam acima do limite", async () => {
    const { deps, jobs } = await harness({
      getMatch: async () => buildMatch({ matchId: "BR1_3000000002" }),
    });

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000002", depth: 1 });

    expect(result).toEqual({ status: "saved", participants: 2, expanded: false });
    expect(jobs).toHaveLength(0);
  });

  it("trata 404 como partida inexistente, sem lançar erro", async () => {
    const { deps, db } = await harness({
      getMatch: async () => {
        throw new RiotApiError(404, "/lol/match/v5/matches/BR1_9");
      },
    });

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_9", depth: 0 });

    expect(result).toEqual({ status: "not-found" });
    expect(await db.select().from(matches)).toHaveLength(0);
  });

  it("grava a ordem de habilidades lida da timeline", async () => {
    const { deps, db } = await harness({
      getMatch: async () => buildMatch(),
      getMatchTimeline: async () =>
        buildTimeline([
          [1, 1],
          [2, 3],
          [1, 3],
          [1, 2, "EVOLVE"],
          [1, 4],
        ]),
    });

    await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 0 });

    const rows = await db
      .select({ puuid: matchParticipants.puuid, skillOrder: matchParticipants.skillOrder })
      .from(matchParticipants)
      .orderBy(matchParticipants.puuid);
    expect(rows).toEqual([
      { puuid: "p1", skillOrder: "QER" },
      { puuid: "p2", skillOrder: "E" },
    ]);
  });

  it("sem timeline (404), grava a partida sem a ordem de habilidades", async () => {
    const { deps, db } = await harness({
      getMatch: async () => buildMatch(),
      getMatchTimeline: async () => {
        throw new RiotApiError(404, "/lol/match/v5/matches/BR1_3000000001/timeline");
      },
    });

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 1 });

    expect(result).toEqual({ status: "saved", participants: 2, expanded: false });
    const rows = await db
      .select({ skillOrder: matchParticipants.skillOrder })
      .from(matchParticipants);
    expect(rows).toEqual([{ skillOrder: null }, { skillOrder: null }]);
  });

  it("recusa partidas fora da fila solo/duo sem gravar nada nem pedir a timeline", async () => {
    const { deps, db } = await harness({
      getMatch: async () => buildMatch({ queueId: 440 }),
      getMatchTimeline: unexpected,
    });

    const result = await handleMatch(deps, { region: "br1", matchId: "BR1_3000000001", depth: 0 });

    expect(result).toEqual({ status: "skipped", reason: "fila 440 fora do escopo" });
    expect(await findExistingMatchIds(db, ["BR1_3000000001"])).toEqual(new Set());
  });
});

async function countingDatabase(): Promise<{ db: Database; queries: string[] }> {
  return createTestDatabaseWithQueries();
}

async function saveStoredMatch(
  db: Database,
  matchId: string,
  puuids: readonly string[],
): Promise<void> {
  await saveMatch(
    db,
    {
      matchId,
      region: "br1",
      queueId: 420,
      patch: "16.23",
      gameVersion: "16.23.1",
      durationSeconds: 1800,
      startedAt: new Date("2026-12-01T00:00:00Z"),
      winnerTeamId: 100,
    },
    puuids.map((puuid, index) => ({
      matchId,
      region: "br1",
      patch: "16.23",
      puuid,
      teamId: index === 0 ? 100 : 200,
      championId: 266,
      role: "TOP",
      spells: [4, 14],
      runes: { primary: [8005], secondary: [8126] },
      items: [3078, 3047, 0, 0, 0, 0, 3340],
      win: index === 0,
    })),
  );
}

describe("expandStoredMatches", () => {
  it("não aumenta o número de consultas quando há mais partidas, até 500 jogadores", async () => {
    const one = await countingDatabase();
    const many = await countingDatabase();
    const oneJobs: IngestJob[] = [];
    const manyJobs: IngestJob[] = [];
    const base = (await harness({})).deps;

    await saveStoredMatch(one.db, "BR1_Q1", ["a1", "a2"]);
    for (let index = 0; index < 20; index += 1) {
      await saveStoredMatch(many.db, `BR1_Q${index}`, [`p${index}a`, `p${index}b`]);
    }
    one.queries.length = 0;
    many.queries.length = 0;

    const now = new Date("2026-12-05T12:00:00Z");
    await expandStoredMatches(
      {
        ...base,
        db: one.db,
        enqueueMany: async (batch) => {
          oneJobs.push(...batch);
        },
      },
      "br1",
      ["BR1_Q1"],
      1,
      now,
    );
    await expandStoredMatches(
      {
        ...base,
        db: many.db,
        enqueueMany: async (batch) => {
          manyJobs.push(...batch);
        },
      },
      "br1",
      Array.from({ length: 20 }, (_, index) => `BR1_Q${index}`),
      1,
      now,
    );

    expect(oneJobs).toHaveLength(2);
    expect(manyJobs).toHaveLength(40);
    expect(many.queries.length).toBe(one.queries.length);
    expect(one.queries.length).toBeGreaterThan(0);
  });

  it("lista vazia não consulta nem enfileira", async () => {
    const { db, queries } = await countingDatabase();
    const jobs: IngestJob[] = [];
    const base = (await harness({})).deps;
    await expandStoredMatches(
      {
        ...base,
        db,
        enqueueMany: async (batch) => {
          jobs.push(...batch);
        },
      },
      "br1",
      [],
      1,
      new Date("2026-12-05T12:00:00Z"),
    );
    expect(queries).toEqual([]);
    expect(jobs).toEqual([]);
  });
});
