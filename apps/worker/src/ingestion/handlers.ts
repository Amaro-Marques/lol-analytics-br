import type { RiotClient } from "@lol/riot/client";
import { RiotApiError } from "@lol/riot/errors";
import { DIVISIONS } from "@lol/riot/schemas";
import type { RegionId } from "@lol/shared/regions";
import { APEX_TIERS, TIERS, type Tier } from "@lol/shared/tiers";
import {
  type Database,
  AGGREGATE_KIND,
  findExistingMatchIds,
  getIngestionCursor,
  getLastFetchedAt,
  getLastFetchedAtMany,
  listParticipantPuuids,
  listParticipantPuuidsForMatches,
  markFetched,
  MATCH_IDS_KIND,
  PURGED_AGGREGATE_CURSOR,
  type PlayerInsert,
  type RankInsert,
  saveMatch,
  upsertPlayers,
  upsertRanks,
} from "@lol/db/ingestion";
import type { ItemGroupsLoader } from "../aggregation/items";
import type { IngestConfig } from "../config";
import type { IngestJob } from "./jobs";
import { mapMatch, RANKED_SOLO_QUEUE_ID, skillOrdersFrom } from "./map-match";

/** Só o que os handlers usam, para os testes trocarem a API por uma versão falsa. */
export type IngestRiot = Pick<
  RiotClient,
  "getLeagueEntries" | "getApexLeague" | "getMatchIds" | "getMatch" | "getMatchTimeline"
>;

export interface HandlerLog {
  warn(fields: Record<string, unknown>, message: string): void;
}

export interface HandlerDeps {
  readonly db: Database;
  readonly riot: IngestRiot;
  readonly enqueue: (job: IngestJob) => Promise<void>;
  /** Enfileira vários jobs de uma vez. Lista vazia não chama a fila. */
  readonly enqueueMany: (jobs: readonly IngestJob[]) => Promise<void>;
  readonly config: IngestConfig;
  /** Elo mínimo configurado em `INGEST_MIN_TIER`. */
  readonly minTier: Tier;
  readonly now: () => Date;
  /** Itens completos e botas do patch, que a agregação de builds usa. */
  readonly itemGroups: ItemGroupsLoader;
  /** Regiões de `INGEST_REGIONS`. Job de outra região é ignorado. */
  readonly regions: ReadonlySet<RegionId>;
  readonly log: HandlerLog;
}

const SOLO_QUEUE = "RANKED_SOLO_5x5";
const DAY_MS = 24 * 60 * 60 * 1000;
const WRITE_CHUNK = 500;

/**
 * Escopo do marco de frescor. A profundidade entra na chave: uma coleta no nível 1 não
 * marca o nível 0 como fresco. Chaves antigas, só com o puuid, não são lidas.
 */
function matchIdsScope(puuid: string, depth: number): string {
  return `${puuid}|${depth}`;
}

type ApexTier = (typeof APEX_TIERS)[number];

function isApexTier(tier: Tier): tier is ApexTier {
  return (APEX_TIERS as readonly Tier[]).includes(tier);
}

function isFresh(last: Date | null, now: Date, refreshAfterMs: number): boolean {
  return last !== null && now.getTime() - last.getTime() < refreshAfterMs;
}

/**
 * Enfileira a coleta de ids dos participantes já gravados. Pula quem está fresco nesta
 * profundidade, para não chamar `getMatchIds` de novo dentro da janela.
 */
export async function expandStoredMatches(
  deps: HandlerDeps,
  region: RegionId,
  matchIds: readonly string[],
  childDepth: number,
  now: Date,
): Promise<void> {
  if (matchIds.length === 0) return;

  const participants = await listParticipantPuuidsForMatches(deps.db, matchIds);
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const { puuid } of participants) {
    if (seen.has(puuid)) continue;
    seen.add(puuid);
    candidates.push(puuid);
  }
  if (candidates.length === 0) return;

  const scopes = candidates.map((puuid) => matchIdsScope(puuid, childDepth));
  const fetched = await getLastFetchedAtMany(deps.db, region, MATCH_IDS_KIND, scopes);
  const jobs: IngestJob[] = [];
  for (const puuid of candidates) {
    const last = fetched.get(matchIdsScope(puuid, childDepth)) ?? null;
    if (isFresh(last, now, deps.config.refreshAfterMs)) continue;
    jobs.push({
      name: "match-ids",
      data: { region, puuid, depth: childDepth },
    });
  }
  await deps.enqueueMany(jobs);
}

/** Elos a semear: do mínimo configurado até Challenger. */
export function tiersFrom(minTier: Tier): Tier[] {
  const start = TIERS.indexOf(minTier);
  return TIERS.filter((_, index) => index >= start);
}

function chunk<T>(items: readonly T[], size = WRITE_CHUNK): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

export interface SeedResult {
  readonly players: number;
  readonly withoutPuuid: number;
}

/**
 * Semeia jogadores do LEAGUE-V4 (ladder por divisão e listas apex) e enfileira a coleta de ids
 * de cada um. Entradas sem puuid são contadas e ignoradas.
 */
export async function handleSeed(deps: HandlerDeps, region: RegionId): Promise<SeedResult> {
  const now = deps.now();
  const seeds = new Map<string, { tier: Tier; division: string | null; entry: SeedEntry }>();
  let withoutPuuid = 0;

  const collect = (entries: readonly SeedEntry[], tier: Tier, division: string | null): void => {
    for (const entry of entries) {
      if (entry.puuid === undefined) {
        withoutPuuid += 1;
        continue;
      }
      seeds.set(entry.puuid, { tier, division, entry });
    }
  };

  for (const tier of tiersFrom(deps.minTier)) {
    if (isApexTier(tier)) {
      const list = await deps.riot.getApexLeague({
        region,
        queue: SOLO_QUEUE,
        tier,
        priority: "ingest",
      });
      collect(list.entries, tier, null);
      continue;
    }

    for (const division of DIVISIONS) {
      for (let page = 1; page <= deps.config.seedPagesPerDivision; page += 1) {
        const entries = await deps.riot.getLeagueEntries({
          region,
          queue: SOLO_QUEUE,
          tier,
          division,
          page,
          priority: "ingest",
        });
        if (entries.length === 0) break;
        collect(entries, tier, division);
      }
    }
  }

  const players: PlayerInsert[] = [];
  const ranks: RankInsert[] = [];
  for (const [puuid, { tier, division, entry }] of seeds) {
    players.push({ puuid, region, discoveredDepth: 0, lastSeenAt: now });
    ranks.push({
      puuid,
      region,
      queue: SOLO_QUEUE,
      tier,
      division,
      lp: entry.leaguePoints,
      wins: entry.wins,
      losses: entry.losses,
    });
  }

  for (const group of chunk(players)) await upsertPlayers(deps.db, group);
  for (const group of chunk(ranks)) await upsertRanks(deps.db, group);
  await deps.enqueueMany(
    [...seeds.keys()].map((puuid) => ({
      name: "match-ids" as const,
      data: { region, puuid, depth: 0 },
    })),
  );

  return { players: seeds.size, withoutPuuid };
}

interface SeedEntry {
  readonly puuid?: string | undefined;
  readonly leaguePoints: number;
  readonly wins: number;
  readonly losses: number;
}

export type MatchIdsResult =
  | { readonly status: "fresh" }
  | { readonly status: "too-deep" }
  | { readonly status: "queued"; readonly found: number; readonly queued: number };

/**
 * Busca os ids recentes de um jogador (ranqueada solo/duo, dentro da janela) e enfileira as
 * partidas que ainda não estão gravadas. Partida já no banco não pede o detalhe de novo: se esta
 * profundidade ainda expande, os participantes que não estão frescos no nível filho entram na
 * fila. O marco de "já buscado" só é gravado depois que a fila aceita esses jobs, e o escopo é
 * `puuid|profundidade`. Não repete a busca da mesma profundidade antes de `refreshAfterMs`.
 */
export async function handleMatchIds(
  deps: HandlerDeps,
  input: { region: RegionId; puuid: string; depth: number },
): Promise<MatchIdsResult> {
  if (input.depth > deps.config.maxDepth) return { status: "too-deep" };

  const now = deps.now();
  const scope = matchIdsScope(input.puuid, input.depth);
  const last = await getLastFetchedAt(deps.db, input.region, MATCH_IDS_KIND, scope);
  if (isFresh(last, now, deps.config.refreshAfterMs)) return { status: "fresh" };

  const ids = await deps.riot.getMatchIds({
    region: input.region,
    puuid: input.puuid,
    queue: RANKED_SOLO_QUEUE_ID,
    type: "ranked",
    count: deps.config.matchesPerPlayer,
    startTime: Math.floor((now.getTime() - deps.config.matchWindowDays * DAY_MS) / 1000),
    priority: "ingest",
  });

  const existing = await findExistingMatchIds(deps.db, ids);
  const missing = ids.filter((matchId) => !existing.has(matchId));
  await deps.enqueueMany(
    missing.map((matchId) => ({
      name: "match" as const,
      data: { region: input.region, matchId, depth: input.depth },
    })),
  );
  // Partida já gravada por um nível mais fundo não pede o detalhe de novo. Se esta profundidade
  // ainda expande, os participantes que não estão frescos no nível filho entram na fila.
  const childDepth = input.depth + 1;
  if (childDepth <= deps.config.maxDepth) {
    const stored = ids.filter((matchId) => existing.has(matchId));
    await expandStoredMatches(deps, input.region, stored, childDepth, now);
  }
  await markFetched(deps.db, input.region, MATCH_IDS_KIND, scope, now);
  return { status: "queued", found: ids.length, queued: missing.length };
}

export type MatchResult =
  | { readonly status: "exists" }
  | { readonly status: "not-found" }
  | { readonly status: "skipped"; readonly reason: string }
  | {
      readonly status: "saved";
      readonly participants: number;
      readonly expanded: boolean;
    };

/**
 * Busca o detalhe de uma partida e a grava com os participantes. Os participantes passam a
 * profundidade do jogador de origem + 1, e são expandidos se ela não passar de `maxDepth`.
 * Partida já gravada também expande os participantes que estão no banco, para a descoberta
 * continuar descendo pela árvore mesmo quando o detalhe não precisa ser buscado de novo.
 */
export async function handleMatch(
  deps: HandlerDeps,
  input: { region: RegionId; matchId: string; depth: number },
): Promise<MatchResult> {
  const existing = await findExistingMatchIds(deps.db, [input.matchId]);
  if (existing.has(input.matchId)) {
    await expandStoredParticipants(deps, input);
    return { status: "exists" };
  }

  let dto;
  try {
    dto = await deps.riot.getMatch({
      region: input.region,
      matchId: input.matchId,
      priority: "ingest",
    });
  } catch (error) {
    if (error instanceof RiotApiError && error.status === 404) return { status: "not-found" };
    throw error;
  }

  const mapped = mapMatch(dto, input.region);
  if (!mapped.ok) return { status: "skipped", reason: mapped.reason };

  const patchMark = await getIngestionCursor(
    deps.db,
    input.region,
    AGGREGATE_KIND,
    mapped.value.match.patch,
  );
  if (patchMark === PURGED_AGGREGATE_CURSOR) {
    return { status: "skipped", reason: "purged-patch" };
  }

  // A timeline só é pedida para partidas que serão gravadas: custa uma chamada a mais por partida.
  const skillOrders = await fetchSkillOrders(deps, input);
  const participants = mapped.value.participants.map((participant) => ({
    ...participant,
    skillOrder: skillOrders.get(participant.puuid) ?? null,
  }));

  const now = deps.now();
  const players: PlayerInsert[] = mapped.value.puuids.map((puuid) => ({
    puuid,
    region: input.region,
    discoveredDepth: input.depth + 1,
    lastSeenAt: now,
  }));

  // Partida, participantes e jogadores na mesma transação: se os jogadores falham, a partida
  // também é desfeita e a nova tentativa grava tudo (ver saveMatch).
  const inserted = await saveMatch(deps.db, mapped.value.match, participants, players);
  if (!inserted) {
    await expandStoredParticipants(deps, input);
    return { status: "exists" };
  }

  const expanded = await expandParticipants(deps, input, mapped.value.puuids);
  return { status: "saved", participants: mapped.value.puuids.length, expanded };
}

/**
 * Enfileira a coleta de ids dos participantes. `expanded` é falso quando a profundidade do
 * filho passaria de `maxDepth`: a partida foi vista, mas a árvore para ali.
 */
async function expandParticipants(
  deps: HandlerDeps,
  input: { region: RegionId; depth: number },
  puuids: readonly string[],
): Promise<boolean> {
  const childDepth = input.depth + 1;
  const expanded = childDepth <= deps.config.maxDepth;
  if (expanded) {
    await deps.enqueueMany(
      puuids.map((puuid) => ({
        name: "match-ids" as const,
        data: { region: input.region, puuid, depth: childDepth },
      })),
    );
  }
  return expanded;
}

/** Retoma a expansão a partir dos participantes já gravados, sem nova chamada à Riot. */
async function expandStoredParticipants(
  deps: HandlerDeps,
  input: { region: RegionId; matchId: string; depth: number },
): Promise<void> {
  const puuids = await listParticipantPuuids(deps.db, input.matchId);
  await expandParticipants(deps, input, puuids);
}

/**
 * Ordem de habilidades dos participantes, lida da timeline. Timeline inexistente (404) não
 * impede gravar a partida: os participantes ficam sem ordem e o backfill pode tentar de novo.
 */
async function fetchSkillOrders(
  deps: HandlerDeps,
  input: { region: RegionId; matchId: string },
): Promise<ReadonlyMap<string, string>> {
  try {
    const timeline = await deps.riot.getMatchTimeline({
      region: input.region,
      matchId: input.matchId,
      priority: "ingest",
    });
    return skillOrdersFrom(timeline);
  } catch (error) {
    if (error instanceof RiotApiError && error.status === 404) return new Map();
    throw error;
  }
}
