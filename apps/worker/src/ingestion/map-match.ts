import type { MatchDto, MatchTimelineDto } from "@lol/riot/schemas";
import type { MatchInsert, ParticipantInsert } from "@lol/db/ingestion";
import { patchFromGameVersion } from "@lol/shared/patch";
import { RANKED_SOLO_QUEUE_ID } from "@lol/shared/queues";

/** Fila ranqueada solo/duo. A ingestão só guarda essa fila. */
export { RANKED_SOLO_QUEUE_ID };

export interface MappedMatch {
  readonly match: MatchInsert;
  readonly participants: readonly ParticipantInsert[];
  /** Puuids de todos os participantes, para a descoberta de novos jogadores. */
  readonly puuids: readonly string[];
}

export type MapResult = { ok: true; value: MappedMatch } | { ok: false; reason: string };

/**
 * Converte a partida da Riot nas linhas gravadas. Partidas fora da fila solo/duo, sem versão
 * válida ou sem vencedor (remake) são recusadas com o motivo, sem lançar erro.
 */
export function mapMatch(dto: MatchDto, region: string): MapResult {
  const { info, metadata } = dto;

  if (info.queueId !== RANKED_SOLO_QUEUE_ID) {
    return { ok: false, reason: `fila ${info.queueId} fora do escopo` };
  }

  const patch = patchFromGameVersion(info.gameVersion);
  if (patch === null) {
    return { ok: false, reason: `versão inválida: ${info.gameVersion}` };
  }

  const winner = info.teams.find((team) => team.win);
  if (winner === undefined) {
    return { ok: false, reason: "partida sem vencedor" };
  }

  const match: MatchInsert = {
    matchId: metadata.matchId,
    region,
    queueId: info.queueId,
    patch,
    gameVersion: info.gameVersion,
    durationSeconds: info.gameDuration,
    startedAt: new Date(info.gameCreation),
    winnerTeamId: winner.teamId,
  };

  const participants: ParticipantInsert[] = info.participants.map((participant) => ({
    matchId: metadata.matchId,
    region,
    patch,
    puuid: participant.puuid,
    teamId: participant.teamId,
    championId: participant.championId,
    role: participant.teamPosition ? participant.teamPosition : null,
    spells: [participant.summoner1Id, participant.summoner2Id],
    runes: { statPerks: participant.perks.statPerks, styles: participant.perks.styles },
    items: participant.items,
    win: participant.win,
  }));

  return {
    ok: true,
    value: {
      match,
      participants,
      puuids: info.participants.map((participant) => participant.puuid),
    },
  };
}

const SKILL_KEYS = ["Q", "W", "E", "R"] as const;
/** Um ponto por nível: depois do 18 não há mais pontos a gastar. */
export const MAX_SKILL_POINTS = 18;

/**
 * Ordem de habilidades de cada participante da timeline, em letras ("QEWQQRQEQ..."): uma por
 * ponto gasto, até o nível 18. Evoluções (EVOLVE) não gastam ponto e ficam de fora. Todo
 * participante da timeline entra no mapa, com texto vazio se não gastou nenhum ponto.
 */
export function skillOrdersFrom(timeline: MatchTimelineDto): Map<string, string> {
  const orders = new Map<string, string>(timeline.participants.map((puuid) => [puuid, ""]));
  for (const event of timeline.skillLevelUps) {
    if (event.levelUpType !== "NORMAL") continue;
    const puuid = timeline.participants[event.participantId - 1];
    const current = puuid === undefined ? undefined : orders.get(puuid);
    if (puuid === undefined || current === undefined || current.length >= MAX_SKILL_POINTS) {
      continue;
    }
    orders.set(puuid, current + SKILL_KEYS[event.skillSlot - 1]);
  }
  return orders;
}
