import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  AGGREGATE_KIND,
  clearAggregateCursors,
  type Database,
  findExistingMatchIds,
  findMatchesWithoutSkillOrder,
  getIngestionCursor,
  getLastFetchedAt,
  getLastFetchedAtMany,
  listParticipantPuuidsForMatches,
  markFetched,
  MATCH_IDS_KIND,
  PURGED_AGGREGATE_CURSOR,
  setIngestionCursor,
  type PlayerInsert,
  saveMatch,
  saveSkillOrders,
  upsertPlayers,
  upsertRanks,
} from "./ingestion";
import * as schema from "./schema";
import { matchParticipants, matches, playerRanks, players } from "./schema";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

async function createTestDb(): Promise<Database> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db;
}

const match = {
  matchId: "BR1_3000000001",
  region: "br1",
  queueId: 420,
  patch: "16.23",
  gameVersion: "16.23.841.8428",
  durationSeconds: 1800,
  startedAt: new Date("2026-12-01T00:00:00Z"),
  winnerTeamId: 100,
};

const participant = {
  matchId: "BR1_3000000001",
  region: "br1",
  patch: "16.23",
  puuid: "puuid-1",
  teamId: 100,
  championId: 266,
  role: "TOP",
  spells: [4, 14],
  runes: { primary: [8005], secondary: [8126] },
  items: [3078, 3047, 0, 0, 0, 0, 3340],
  win: true,
};

const rank = {
  puuid: "puuid-1",
  region: "br1",
  queue: "RANKED_SOLO_5x5",
  tier: "PLATINUM",
  division: "IV",
  lp: 0,
  wins: 275,
  losses: 262,
};

describe("upsertPlayers", () => {
  it("mantém a menor profundidade quando o jogador é encontrado de novo", async () => {
    const db = await createTestDb();
    await upsertPlayers(db, [{ puuid: "p1", region: "br1", discoveredDepth: 2 }]);

    await upsertPlayers(db, [{ puuid: "p1", region: "br1", discoveredDepth: 0 }]);
    await upsertPlayers(db, [{ puuid: "p1", region: "br1", discoveredDepth: 3 }]);

    const [row] = await db.select().from(players);
    expect(row?.discoveredDepth).toBe(0);
  });

  it("aceita o mesmo puuid repetido no mesmo lote e fica com a menor profundidade", async () => {
    const db = await createTestDb();

    await upsertPlayers(db, [
      { puuid: "p1", region: "br1", discoveredDepth: 1 },
      { puuid: "p1", region: "br1", discoveredDepth: 0 },
    ]);

    const rows = await db.select().from(players);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.discoveredDepth).toBe(0);
  });
});

describe("saveMatch", () => {
  it("grava a partida e os participantes na primeira vez e não duplica na segunda", async () => {
    const db = await createTestDb();

    const first = await saveMatch(db, match, [participant]);
    const second = await saveMatch(db, { ...match, durationSeconds: 999 }, [participant]);

    expect(first).toBe(true);
    expect(second).toBe(false);
    const [stored] = await db.select().from(matches);
    expect(stored?.durationSeconds).toBe(1800);
    expect(await db.select().from(matchParticipants)).toHaveLength(1);
  });

  it("grava os jogadores junto com a partida", async () => {
    const db = await createTestDb();

    await saveMatch(
      db,
      match,
      [participant],
      [{ puuid: "puuid-1", region: "br1", discoveredDepth: 1 }],
    );

    const [stored] = await db.select().from(players);
    expect(stored?.puuid).toBe("puuid-1");
    expect(stored?.discoveredDepth).toBe(1);
  });

  it("desfaz a partida quando os jogadores não podem ser gravados", async () => {
    const db = await createTestDb();
    // region é NOT NULL: essa linha faz o insert de jogadores falhar depois de a partida ser gravada.
    const invalidPlayer = { puuid: "puuid-x", region: null } as unknown as PlayerInsert;

    await expect(saveMatch(db, match, [participant], [invalidPlayer])).rejects.toThrow();

    expect(await db.select().from(matches)).toHaveLength(0);
    expect(await db.select().from(matchParticipants)).toHaveLength(0);
  });

  it("não toca nos jogadores quando a partida já existe", async () => {
    const db = await createTestDb();
    await saveMatch(
      db,
      match,
      [participant],
      [{ puuid: "puuid-1", region: "br1", discoveredDepth: 1 }],
    );

    const second = await saveMatch(
      db,
      match,
      [participant],
      [{ puuid: "puuid-1", region: "br1", discoveredDepth: 0 }],
    );

    expect(second).toBe(false);
    const [stored] = await db.select().from(players);
    expect(stored?.discoveredDepth).toBe(1);
  });
});

describe("findExistingMatchIds", () => {
  it("devolve só os ids que já estão gravados", async () => {
    const db = await createTestDb();
    await saveMatch(db, match, []);

    const existing = await findExistingMatchIds(db, [match.matchId, "BR1_0000000000"]);

    expect([...existing]).toEqual([match.matchId]);
  });

  it("não consulta o banco quando a lista está vazia", async () => {
    const db = await createTestDb();

    expect((await findExistingMatchIds(db, [])).size).toBe(0);
  });
});

describe("ordem de habilidades", () => {
  it("grava a ordem dos participantes e tira a partida da lista do backfill", async () => {
    const db = await createTestDb();
    await saveMatch(db, match, [participant, { ...participant, puuid: "puuid-2", teamId: 200 }]);
    await saveMatch(db, { ...match, matchId: "BR1_3000000002" }, [
      { ...participant, matchId: "BR1_3000000002", skillOrder: "QWE" },
    ]);

    expect(await findMatchesWithoutSkillOrder(db, "br1")).toEqual([match.matchId]);

    await saveSkillOrders(
      db,
      match.matchId,
      new Map([
        ["puuid-1", "QEWQQRQEQEREEWWRWW"],
        ["puuid-2", ""],
        ["outro-puuid", "WWW"],
      ]),
    );

    const rows = await db
      .select({ puuid: matchParticipants.puuid, skillOrder: matchParticipants.skillOrder })
      .from(matchParticipants)
      .where(eq(matchParticipants.matchId, match.matchId))
      .orderBy(matchParticipants.puuid);
    expect(rows).toEqual([
      { puuid: "puuid-1", skillOrder: "QEWQQRQEQEREEWWRWW" },
      { puuid: "puuid-2", skillOrder: "" },
    ]);
    expect(await findMatchesWithoutSkillOrder(db, "br1")).toEqual([]);
  });
});

describe("upsertRanks", () => {
  it("atualiza o rank existente em vez de duplicar a linha", async () => {
    const db = await createTestDb();
    await upsertPlayers(db, [{ puuid: "puuid-1", region: "br1" }]);
    await upsertRanks(db, [rank]);

    await upsertRanks(db, [{ ...rank, lp: 45, wins: 276 }]);

    const rows = await db.select().from(playerRanks);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.lp).toBe(45);
    expect(rows[0]?.wins).toBe(276);
  });
});

describe("ingestion_state", () => {
  it("registra e atualiza a última coleta de ids de um jogador", async () => {
    const db = await createTestDb();
    const first = new Date("2026-12-05T10:00:00Z");
    const second = new Date("2026-12-05T12:00:00Z");

    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "puuid-1")).toBeNull();

    await markFetched(db, "br1", MATCH_IDS_KIND, "puuid-1", first);
    await markFetched(db, "br1", MATCH_IDS_KIND, "puuid-1", second);

    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "puuid-1")).toEqual(second);
  });

  it("a migration 0007 apaga o marco antigo de match_ids e preserva o escopo com profundidade", async () => {
    const db = await createTestDb();
    const at = new Date("2026-12-05T10:00:00Z");
    await markFetched(db, "br1", MATCH_IDS_KIND, "puuid-antigo", at);
    await markFetched(db, "br1", MATCH_IDS_KIND, "puuid-antigo|0", at);
    await markFetched(db, "br1", "ladder_seed", "DIAMOND", at);

    const migrationPath = fileURLToPath(
      new URL("../migrations/0007_legacy_match_id_scopes.sql", import.meta.url),
    );
    const statement = readFileSync(migrationPath, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("--"))
      .join("\n");
    await db.execute(sql.raw(statement));

    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "puuid-antigo")).toBeNull();
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "puuid-antigo|0")).toEqual(at);
    expect(await getLastFetchedAt(db, "br1", "ladder_seed", "DIAMOND")).toEqual(at);
  });

  it("grava e lê o cursor da agregação, e trata cursor vazio como ausente", async () => {
    const db = await createTestDb();

    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toBeNull();

    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23", "v1|100|3|2026-12-01");
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toBe(
      "v1|100|3|2026-12-01",
    );

    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23", "");
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toBeNull();
  });

  it("zera os marcos de agregação da região e preserva o marco purged", async () => {
    const db = await createTestDb();
    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23", "v1|100|3|t");
    await setIngestionCursor(db, "br1", AGGREGATE_KIND, "16.22", PURGED_AGGREGATE_CURSOR);
    await setIngestionCursor(db, "kr", AGGREGATE_KIND, "16.23", "v1|100|1|t");
    await markFetched(db, "br1", MATCH_IDS_KIND, "puuid-1", new Date("2026-12-05T10:00:00Z"));

    await clearAggregateCursors(db, "br1");

    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.23")).toBeNull();
    expect(await getIngestionCursor(db, "br1", AGGREGATE_KIND, "16.22")).toBe(
      PURGED_AGGREGATE_CURSOR,
    );
    expect(await getIngestionCursor(db, "kr", AGGREGATE_KIND, "16.23")).toBe("v1|100|1|t");
    expect(await getLastFetchedAt(db, "br1", MATCH_IDS_KIND, "puuid-1")).toEqual(
      new Date("2026-12-05T10:00:00Z"),
    );
  });
});

describe("consultas em lote", () => {
  it("lista vazia não devolve participantes nem marcos", async () => {
    const db = await createTestDb();
    expect(await listParticipantPuuidsForMatches(db, [])).toEqual([]);
    expect(await getLastFetchedAtMany(db, "br1", MATCH_IDS_KIND, [])).toEqual(new Map());
  });

  it("mantém a ordem das partidas pedidas e, em cada uma, o puuid", async () => {
    const db = await createTestDb();
    await saveMatch(db, { ...match, matchId: "BR1_A" }, [
      { ...participant, matchId: "BR1_A", puuid: "z" },
      { ...participant, matchId: "BR1_A", puuid: "a" },
    ]);
    await saveMatch(db, { ...match, matchId: "BR1_B" }, [
      { ...participant, matchId: "BR1_B", puuid: "m" },
    ]);

    expect(await listParticipantPuuidsForMatches(db, ["BR1_B", "BR1_A"])).toEqual([
      { matchId: "BR1_B", puuid: "m" },
      { matchId: "BR1_A", puuid: "a" },
      { matchId: "BR1_A", puuid: "z" },
    ]);
  });

  it("lê vários marcos e omite o escopo que nunca foi coletado", async () => {
    const db = await createTestDb();
    const at = new Date("2026-12-05T10:00:00Z");
    await markFetched(db, "br1", MATCH_IDS_KIND, "p1|1", at);

    const found = await getLastFetchedAtMany(db, "br1", MATCH_IDS_KIND, ["p1|1", "p2|1"]);
    expect(found.get("p1|1")).toEqual(at);
    expect(found.has("p2|1")).toBe(false);
  });

  it("lê mais de 500 marcos sem perder nem repetir na quebra em blocos", async () => {
    const db = await createTestDb();
    const at = new Date("2026-12-05T10:00:00Z");
    const scopes = Array.from({ length: 501 }, (_, index) => `p${index}|1`);
    for (const scope of scopes) {
      await markFetched(db, "br1", MATCH_IDS_KIND, scope, at);
    }

    const found = await getLastFetchedAtMany(db, "br1", MATCH_IDS_KIND, scopes);
    expect(found.size).toBe(501);
    expect([...found.keys()].sort()).toEqual([...scopes].sort());
    expect(found.get("p0|1")).toEqual(at);
    expect(found.get("p500|1")).toEqual(at);
  });
});
