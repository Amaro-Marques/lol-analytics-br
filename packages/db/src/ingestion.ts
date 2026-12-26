/**
 * Consultas da ingestão. Todas são idempotentes: rodar de novo o mesmo trabalho não duplica
 * partidas, participantes, jogadores nem ranks.
 */
import { and, asc, desc, eq, inArray, isNull, max, min, ne, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";
import { ingestionState, matchParticipants, matches, playerRanks, players } from "./schema";

/** Conexão de runtime (postgres-js) ou de teste (PGlite), com o mesmo schema. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export type MatchInsert = typeof matches.$inferInsert;
export type ParticipantInsert = typeof matchParticipants.$inferInsert;
export type PlayerInsert = typeof players.$inferInsert;
export type RankInsert = typeof playerRanks.$inferInsert;

/** Tipo de trabalho registrado em `ingestion_state` para a última coleta de ids de um jogador. */
export const MATCH_IDS_KIND = "match_ids";

/** Marco da agregação de um patch. O escopo é o próprio patch. */
export const AGGREGATE_KIND = "aggregate";

/**
 * Marco de um patch cujas partidas brutas já foram limpas (H4b). O backfill de habilidades não
 * zera esse cursor: a limpeza ainda pode estar no meio, e recalcular sobre dados pela metade
 * apagaria a estatística boa.
 */
export const PURGED_AGGREGATE_CURSOR = "purged";

/**
 * Cadastra jogadores. Se o puuid já existe, mantém a menor profundidade: um jogador semente
 * (profundidade 0) nunca vira descoberto só porque apareceu numa partida antes.
 *
 * As linhas são enviadas ordenadas por puuid. Dois inserts concorrentes com jogadores em comum
 * travam as linhas sempre na mesma ordem, então não formam ciclo de lock (deadlock).
 */
export async function upsertPlayers(db: Database, rows: readonly PlayerInsert[]): Promise<void> {
  const unique = new Map<string, PlayerInsert>();
  for (const row of rows) {
    const current = unique.get(row.puuid);
    if (current === undefined || (row.discoveredDepth ?? 0) < (current.discoveredDepth ?? 0)) {
      unique.set(row.puuid, row);
    }
  }
  if (unique.size === 0) return;

  await db
    .insert(players)
    .values([...unique.values()].sort(byPuuid))
    .onConflictDoUpdate({
      target: players.puuid,
      set: { discoveredDepth: sql`least(${players.discoveredDepth}, excluded.discovered_depth)` },
    });
}

/** Grava ou atualiza o rank de um jogador numa fila. */
export async function upsertRanks(db: Database, rows: readonly RankInsert[]): Promise<void> {
  const unique = new Map<string, RankInsert>();
  for (const row of rows) unique.set(`${row.puuid}|${row.queue}`, row);
  if (unique.size === 0) return;

  await db
    .insert(playerRanks)
    .values([...unique.values()])
    .onConflictDoUpdate({
      target: [playerRanks.puuid, playerRanks.queue],
      set: {
        region: sql`excluded.region`,
        tier: sql`excluded.tier`,
        division: sql`excluded.division`,
        lp: sql`excluded.lp`,
        wins: sql`excluded.wins`,
        losses: sql`excluded.losses`,
        updatedAt: sql`now()`,
      },
    });
}

/**
 * Grava a partida, os participantes e os jogadores numa transação. Retorna `false` se a partida
 * já existia, sem tocar em participantes nem em jogadores.
 *
 * Os jogadores entram na mesma transação: se a gravação deles falhar, a partida também é desfeita.
 * Assim a nova tentativa do job grava tudo de novo, em vez de achar a partida já gravada e pular
 * os jogadores.
 */
export async function saveMatch(
  db: Database,
  match: MatchInsert,
  participants: readonly ParticipantInsert[],
  playerRows: readonly PlayerInsert[] = [],
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(matches)
      .values(match)
      .onConflictDoNothing()
      .returning({ matchId: matches.matchId });
    if (inserted.length === 0) return false;

    if (participants.length > 0) {
      await tx
        .insert(matchParticipants)
        .values([...participants])
        .onConflictDoNothing();
    }
    await upsertPlayers(tx, playerRows);
    return true;
  });
}

function byPuuid(a: PlayerInsert, b: PlayerInsert): number {
  if (a.puuid === b.puuid) return 0;
  return a.puuid < b.puuid ? -1 : 1;
}

/** Puuids dos participantes já gravados, em ordem estável, para retomar a expansão. */
export async function listParticipantPuuids(db: Database, matchId: string): Promise<string[]> {
  const rows = await db
    .select({ puuid: matchParticipants.puuid })
    .from(matchParticipants)
    .where(eq(matchParticipants.matchId, matchId))
    .orderBy(matchParticipants.puuid);
  return rows.map((row) => row.puuid);
}

/** Teto de ids por consulta e por lote da fila. Igual ao `WRITE_CHUNK` do worker. */
const IN_CHUNK = 500;

function chunk<T>(items: readonly T[], size = IN_CHUNK): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

/**
 * Participantes de várias partidas. A ordem é a das partidas pedidas e, dentro de cada uma,
 * o puuid. Lista vazia não consulta. Blocos de 500 ids.
 */
export async function listParticipantPuuidsForMatches(
  db: Database,
  matchIds: readonly string[],
): Promise<Array<{ matchId: string; puuid: string }>> {
  if (matchIds.length === 0) return [];

  const byMatch = new Map<string, string[]>();
  for (const group of chunk(matchIds)) {
    const rows = await db
      .select({ matchId: matchParticipants.matchId, puuid: matchParticipants.puuid })
      .from(matchParticipants)
      .where(inArray(matchParticipants.matchId, [...group]));
    for (const row of rows) {
      const list = byMatch.get(row.matchId);
      if (list === undefined) byMatch.set(row.matchId, [row.puuid]);
      else list.push(row.puuid);
    }
  }

  const ordered: Array<{ matchId: string; puuid: string }> = [];
  for (const matchId of matchIds) {
    const puuids = byMatch.get(matchId) ?? [];
    puuids.sort();
    for (const puuid of puuids) ordered.push({ matchId, puuid });
  }
  return ordered;
}

/** Devolve, entre os ids informados, os que já estão gravados. */
export async function findExistingMatchIds(
  db: Database,
  matchIds: readonly string[],
): Promise<Set<string>> {
  if (matchIds.length === 0) return new Set();

  const rows = await db
    .select({ matchId: matches.matchId })
    .from(matches)
    .where(inArray(matches.matchId, [...matchIds]));
  return new Set(rows.map((row) => row.matchId));
}

/**
 * Partidas da região com algum participante ainda sem ordem de habilidades, das mais novas para
 * as mais antigas. Usado pelo backfill da timeline.
 */
export async function findMatchesWithoutSkillOrder(
  db: Database,
  region: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ matchId: matchParticipants.matchId })
    .from(matchParticipants)
    .where(and(eq(matchParticipants.region, region), isNull(matchParticipants.skillOrder)))
    .orderBy(desc(matchParticipants.matchId));
  return rows.map((row) => row.matchId);
}

/**
 * Grava a ordem de habilidades dos participantes de uma partida já salva, num só UPDATE.
 * `orders` vai de puuid para a ordem em letras ("QWEQ..."); puuid fora da partida é ignorado.
 */
export async function saveSkillOrders(
  db: Database,
  matchId: string,
  orders: ReadonlyMap<string, string>,
): Promise<void> {
  if (orders.size === 0) return;

  const values = sql.join(
    [...orders].map(([puuid, order]) => sql`(${puuid}::text, ${order}::text)`),
    sql`, `,
  );
  await db.execute(sql`
    update match_participants as participant
    set skill_order = incoming.skill_order
    from (values ${values}) as incoming (puuid, skill_order)
    where participant.match_id = ${matchId} and participant.puuid = incoming.puuid
  `);
}

/** Quando a região/escopo foi coletado pela última vez, ou `null` se nunca foi. */
export async function getLastFetchedAt(
  db: Database,
  region: string,
  kind: string,
  scope: string,
): Promise<Date | null> {
  const rows = await db
    .select({ updatedAt: ingestionState.updatedAt })
    .from(ingestionState)
    .where(
      and(
        eq(ingestionState.region, region),
        eq(ingestionState.kind, kind),
        eq(ingestionState.scope, scope),
      ),
    )
    .limit(1);
  return rows[0]?.updatedAt ?? null;
}

/**
 * Última coleta de vários escopos da mesma região e tipo. Escopo sem marco não entra no mapa.
 * Lista vazia não consulta. Blocos de 500 escopos.
 */
export async function getLastFetchedAtMany(
  db: Database,
  region: string,
  kind: string,
  scopes: readonly string[],
): Promise<Map<string, Date>> {
  const found = new Map<string, Date>();
  if (scopes.length === 0) return found;

  for (const group of chunk(scopes)) {
    const rows = await db
      .select({ scope: ingestionState.scope, updatedAt: ingestionState.updatedAt })
      .from(ingestionState)
      .where(
        and(
          eq(ingestionState.region, region),
          eq(ingestionState.kind, kind),
          inArray(ingestionState.scope, [...group]),
        ),
      );
    for (const row of rows) found.set(row.scope, row.updatedAt);
  }
  return found;
}

/** Registra que a região/escopo foi coletado em `at`. */
export async function markFetched(
  db: Database,
  region: string,
  kind: string,
  scope: string,
  at: Date,
): Promise<void> {
  await db
    .insert(ingestionState)
    .values({ region, kind, scope, updatedAt: at })
    .onConflictDoUpdate({
      target: [ingestionState.region, ingestionState.kind, ingestionState.scope],
      set: { updatedAt: at },
    });
}

/** Cursor gravado para a região/escopo, ou `null` se a linha não existe ou o cursor está vazio. */
export async function getIngestionCursor(
  db: Database,
  region: string,
  kind: string,
  scope: string,
): Promise<string | null> {
  const rows = await db
    .select({ cursor: ingestionState.cursor })
    .from(ingestionState)
    .where(
      and(
        eq(ingestionState.region, region),
        eq(ingestionState.kind, kind),
        eq(ingestionState.scope, scope),
      ),
    )
    .limit(1);
  const cursor = rows[0]?.cursor;
  return cursor === undefined || cursor === null || cursor === "" ? null : cursor;
}

/** Grava o cursor da região/escopo, criando a linha se ainda não existir. */
export async function setIngestionCursor(
  db: Database,
  region: string,
  kind: string,
  scope: string,
  cursor: string,
): Promise<void> {
  await db
    .insert(ingestionState)
    .values({ region, kind, scope, cursor, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [ingestionState.region, ingestionState.kind, ingestionState.scope],
      set: { cursor, updatedAt: new Date() },
    });
}

/**
 * Grava o marco da agregação, sem substituir `purged`. A condição vai no próprio upsert:
 * ler e depois gravar deixaria a limpeza perder a corrida.
 */
export async function setAggregateCursorIfNotPurged(
  db: Database,
  region: string,
  patch: string,
  cursor: string,
): Promise<void> {
  await db
    .insert(ingestionState)
    .values({
      region,
      kind: AGGREGATE_KIND,
      scope: patch,
      cursor,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [ingestionState.region, ingestionState.kind, ingestionState.scope],
      set: { cursor, updatedAt: new Date() },
      setWhere: sql`${ingestionState.cursor} is distinct from ${PURGED_AGGREGATE_CURSOR}`,
    });
}

/**
 * Trava a linha do marco de agregação. Só vale dentro de uma transação: a limpeza confere
 * a impressão digital e grava `purged` enquanto segura essa trava.
 */
export async function lockAggregateCursor(
  db: Database,
  region: string,
  patch: string,
): Promise<string | null> {
  const rows = await db
    .select({ cursor: ingestionState.cursor })
    .from(ingestionState)
    .where(
      and(
        eq(ingestionState.region, region),
        eq(ingestionState.kind, AGGREGATE_KIND),
        eq(ingestionState.scope, patch),
      ),
    )
    .for("update")
    .limit(1);
  const cursor = rows[0]?.cursor;
  return cursor === undefined || cursor === null || cursor === "" ? null : cursor;
}

/**
 * Zera o marco de agregação de cada patch da região, para a próxima rodada recalcular. Não mexe
 * em marco `purged`: a limpeza de partidas (H4b) ainda pode estar no meio.
 */
export async function clearAggregateCursors(db: Database, region: string): Promise<void> {
  await db
    .update(ingestionState)
    .set({ cursor: "" })
    .where(
      and(
        eq(ingestionState.region, region),
        eq(ingestionState.kind, AGGREGATE_KIND),
        or(isNull(ingestionState.cursor), ne(ingestionState.cursor, PURGED_AGGREGATE_CURSOR)),
      ),
    );
}

/** Resumo das partidas brutas de um patch, para a simulação da limpeza. */
export interface PatchMatchSummary {
  readonly patch: string;
  readonly matches: number;
  readonly participants: number;
  readonly firstStartedAt: Date | null;
  readonly lastStartedAt: Date | null;
}

/** Patches com partidas gravadas na região, com contagem, participantes e intervalo de datas. */
export async function listPatchMatchSummaries(
  db: Database,
  region: string,
): Promise<PatchMatchSummary[]> {
  const rows = await db
    .select({
      patch: matches.patch,
      matches: sql<number>`count(*)::int`,
      firstStartedAt: min(matches.startedAt),
      lastStartedAt: max(matches.startedAt),
    })
    .from(matches)
    .where(eq(matches.region, region))
    .groupBy(matches.patch);

  const participantRows = await db
    .select({
      patch: matchParticipants.patch,
      participants: sql<number>`count(*)::int`,
    })
    .from(matchParticipants)
    .where(eq(matchParticipants.region, region))
    .groupBy(matchParticipants.patch);
  const participantsByPatch = new Map(
    participantRows.map((row) => [row.patch, row.participants] as const),
  );

  return rows.map((row) => ({
    patch: row.patch,
    matches: row.matches,
    participants: participantsByPatch.get(row.patch) ?? 0,
    firstStartedAt: row.firstStartedAt,
    lastStartedAt: row.lastStartedAt,
  }));
}

/** Próximo lote de ids de partida de um patch, em ordem estável. */
export async function listMatchIdsForPatch(
  db: Database,
  region: string,
  patch: string,
  limit: number,
): Promise<string[]> {
  const rows = await db
    .select({ matchId: matches.matchId })
    .from(matches)
    .where(and(eq(matches.region, region), eq(matches.patch, patch)))
    .orderBy(asc(matches.matchId))
    .limit(limit);
  return rows.map((row) => row.matchId);
}

/** Roda o trabalho numa transação só de leitura. A simulação da limpeza usa isto. */
export async function withReadOnly<T>(db: Database, fn: (tx: Database) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    return fn(tx);
  });
}

/** Apaga as partidas pedidas. Os participantes saem pela FK em cascata. */
export async function deleteMatchesByIds(
  db: Database,
  matchIds: readonly string[],
): Promise<number> {
  if (matchIds.length === 0) return 0;
  const deleted = await db
    .delete(matches)
    .where(inArray(matches.matchId, [...matchIds]))
    .returning({ matchId: matches.matchId });
  return deleted.length;
}
