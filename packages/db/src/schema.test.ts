import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ingestionState, matchParticipants, matches, playerRanks, players } from "./schema";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** Banco em memória com todas as migrações aplicadas, como o Postgres real faria. */
async function createTestDb() {
  const client = new PGlite();
  const db = drizzle(client);
  await migrate(db, { migrationsFolder });
  return { client, db };
}

const match = {
  matchId: "BR1_3000000001",
  region: "br1",
  queueId: 420,
  patch: "16.10",
  gameVersion: "16.10.123",
  durationSeconds: 1800,
  startedAt: new Date("2026-12-01T00:00:00Z"),
  winnerTeamId: 100,
};

const participant = {
  matchId: "BR1_3000000001",
  region: "br1",
  patch: "16.10",
  puuid: "puuid-1",
  teamId: 100,
  championId: 266,
  role: "TOP",
  spells: [4, 14],
  runes: { primary: [8005], secondary: [8126] },
  items: [3078, 3047, 0, 0, 0, 0, 3340],
  win: true,
};

describe("migrações", () => {
  it("criam as sete tabelas do modelo", async () => {
    const { client } = await createTestDb();

    const result = await client.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by table_name",
    );

    expect(result.rows.map((row) => row.table_name)).toEqual([
      "champion_build_options",
      "champion_role_stats",
      "ingestion_state",
      "match_participants",
      "matches",
      "player_ranks",
      "players",
    ]);
  });
});

describe("idempotência da ingestão", () => {
  it("reinserir a mesma partida não cria duplicata nem altera a primeira versão", async () => {
    const { db } = await createTestDb();

    await db.insert(matches).values(match).onConflictDoNothing();
    await db
      .insert(matches)
      .values({ ...match, durationSeconds: 999 })
      .onConflictDoNothing();

    const rows = await db.select().from(matches);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.durationSeconds).toBe(1800);
  });

  it("o mesmo participante não entra duas vezes na mesma partida", async () => {
    const { db } = await createTestDb();
    await db.insert(matches).values(match);

    await db.insert(matchParticipants).values(participant).onConflictDoNothing();
    await db.insert(matchParticipants).values(participant).onConflictDoNothing();

    const rows = await db.select().from(matchParticipants);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.items).toEqual([3078, 3047, 0, 0, 0, 0, 3340]);
  });

  it("ingestion_state não aceita o mesmo trabalho duas vezes", async () => {
    const { db } = await createTestDb();
    const job = { region: "br1", kind: "ladder_seed", scope: "RANKED_SOLO_5x5:DIAMOND:I" };

    await db.insert(ingestionState).values(job);

    await expect(db.insert(ingestionState).values(job)).rejects.toThrow();
  });
});

describe("integridade referencial", () => {
  it("participante sem partida é recusado", async () => {
    const { db } = await createTestDb();

    await expect(db.insert(matchParticipants).values(participant)).rejects.toThrow();
  });

  it("rank sem jogador é recusado", async () => {
    const { db } = await createTestDb();

    await expect(
      db.insert(playerRanks).values({
        puuid: "desconhecido",
        region: "br1",
        queue: "RANKED_SOLO_5x5",
        tier: "DIAMOND",
        division: "I",
        lp: 50,
        wins: 10,
        losses: 8,
      }),
    ).rejects.toThrow();
  });

  it("apagar a partida apaga seus participantes", async () => {
    const { db } = await createTestDb();
    await db.insert(matches).values(match);
    await db.insert(matchParticipants).values(participant);

    await db.delete(matches);

    expect(await db.select().from(matchParticipants)).toHaveLength(0);
  });

  it("apagar o jogador apaga seus ranks", async () => {
    const { db } = await createTestDb();
    await db.insert(players).values({ puuid: "puuid-1", region: "br1" });
    await db.insert(playerRanks).values({
      puuid: "puuid-1",
      region: "br1",
      queue: "RANKED_SOLO_5x5",
      tier: "DIAMOND",
      division: "I",
      lp: 50,
      wins: 10,
      losses: 8,
    });

    await db.delete(players);

    expect(await db.select().from(playerRanks)).toHaveLength(0);
  });
});
