import Image from "next/image";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { RegionId } from "@lol/shared/regions";
import { eloLabel, POSITION_LABELS } from "@/components/profile-view";
import { loadLatestChampionIndex, type ChampionInfo } from "@/lib/ddragon";
import { formatPercent } from "@/lib/meta-view";
import {
  findLiveGame,
  isLiveStatsEnabled,
  loadPlayerIdentity,
  loadRecentStats,
  rankKindFor,
  type KdaAverage,
  type LiveGame,
  type LiveParticipant,
  type PlayerRanks,
  type PlayerStats,
  type RankKind,
} from "@/lib/live-game";
import { winRate } from "@/lib/profile";

// A hora de início não muda, então formatar não depende do relógio da renderização.
const startFormat = new Intl.DateTimeFormat("pt-BR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "America/Sao_Paulo",
});

const TEAM_LABELS: Record<number, string> = {
  100: "Time azul",
  200: "Time vermelho",
};

const QUEUE_LABELS: Record<number, string> = {
  420: "Ranqueada solo/duo",
  440: "Ranqueada flex",
};

const MODE_LABELS: Record<string, string> = {
  CLASSIC: "Modo clássico",
  ARAM: "ARAM",
  URF: "URF",
};

const sectionClass = "border-t border-line pt-6";
const headingClass = "font-display text-xl text-parchment";
const linkClass =
  "w-fit text-parchment underline underline-offset-4 hover:text-gold-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold";

type Champions = ReadonlyMap<number, ChampionInfo>;

interface LiveGameViewProps {
  readonly region: RegionId;
  readonly puuid: string;
  readonly profileHref: string;
}

/**
 * Partida ao vivo. A consulta à partida é a primeira coisa a ser esperada. Depois, cada jogador
 * carrega o próprio Riot ID, elo e (com a flag ligada) estatísticas dentro de um Suspense, então a
 * lista aparece aos poucos.
 */
export async function LiveGameView({ region, puuid, profileHref }: LiveGameViewProps) {
  let game: LiveGame | null;
  try {
    game = await findLiveGame(region, puuid);
  } catch (error) {
    console.error("Falha ao buscar a partida ao vivo", { region, error });
    return <LiveGameUnavailable />;
  }
  if (game === null) return <NotInGame profileHref={profileHref} />;

  const champions = await loadLatestChampionIndex();
  const queueLabel =
    (game.queueId !== null ? QUEUE_LABELS[game.queueId] : undefined) ??
    MODE_LABELS[game.gameMode] ??
    game.gameMode;
  const startLabel = startFormat.format(new Date(game.gameStartTimeMs));
  const rankKind = rankKindFor(game.queueId);
  // Estatísticas recentes só nas filas ranqueadas e só com a flag ligada.
  const statsQueueId = isLiveStatsEnabled() && rankKind !== null ? game.queueId : null;

  return (
    <>
      <p className="text-mist">
        {queueLabel} · Início às {startLabel}
      </p>

      {groupByTeam(game.participants).map(([teamId, participants]) => (
        <section key={teamId} aria-labelledby={`time-${teamId}`} className={sectionClass}>
          <h2 id={`time-${teamId}`} className={headingClass}>
            {TEAM_LABELS[teamId] ?? `Time ${teamId}`}
          </h2>
          <ul className="mt-4 divide-y divide-line/60">
            {participants.map((participant, index) => (
              <li key={participant.puuid ?? `${teamId}-${index}`} className="py-3">
                <Suspense
                  fallback={<ParticipantSkeleton participant={participant} champions={champions} />}
                >
                  <ParticipantRow
                    region={region}
                    participant={participant}
                    champions={champions}
                    rankKind={rankKind}
                    statsQueueId={statsQueueId}
                  />
                </Suspense>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

export function LiveGameLoading() {
  return <p className="text-mist">Buscando a partida…</p>;
}

function groupByTeam(participants: readonly LiveParticipant[]): [number, LiveParticipant[]][] {
  const teams = new Map<number, LiveParticipant[]>();
  for (const participant of participants) {
    const list = teams.get(participant.teamId) ?? [];
    list.push(participant);
    teams.set(participant.teamId, list);
  }
  return [...teams.entries()].sort(([a], [b]) => a - b);
}

function championLabel(championId: number, champions: Champions): string {
  return champions.get(championId)?.name ?? `Campeão ${championId}`;
}

function ParticipantSkeleton({
  participant,
  champions,
}: {
  readonly participant: LiveParticipant;
  readonly champions: Champions;
}) {
  return (
    <Row
      champion={champions.get(participant.championId)}
      championName={championLabel(participant.championId, champions)}
      identity="Carregando…"
      rank="—"
    />
  );
}

/**
 * Um participante. Bot e jogador que esconde a partida não são identificados: a página mostra o
 * campeão e nada que identifique a conta.
 */
async function ParticipantRow({
  region,
  participant,
  champions,
  rankKind,
  statsQueueId,
}: {
  readonly region: RegionId;
  readonly participant: LiveParticipant;
  readonly champions: Champions;
  readonly rankKind: RankKind | null;
  readonly statsQueueId: number | null;
}) {
  const player = await describePlayer(region, participant, rankKind);
  return (
    <Row
      champion={champions.get(participant.championId)}
      championName={championLabel(participant.championId, champions)}
      identity={player.identity}
      rank={player.rank}
      rankDetail={player.rankDetail}
      recent={
        statsQueueId === null ? null : (
          // Estatísticas são a parte mais cara: a linha de cima já aparece sem elas.
          <Suspense fallback={<RecentFallback />}>
            <RecentLine
              region={region}
              participant={participant}
              queueId={statsQueueId}
              champions={champions}
            />
          </Suspense>
        )
      }
    />
  );
}

function RecentFallback() {
  return <p className="pl-11 text-sm text-mist">Carregando partidas recentes…</p>;
}

interface PlayerLine {
  readonly identity: string;
  readonly rank: string;
  /** Taxa de vitória e partidas na fila da partida. Null quando não há elo nela. */
  readonly rankDetail: string | null;
}

async function describePlayer(
  region: RegionId,
  participant: LiveParticipant,
  rankKind: RankKind | null,
): Promise<PlayerLine> {
  if (participant.bot) return { identity: "Bot", rank: "—", rankDetail: null };
  if (participant.puuid === null) {
    return { identity: "Jogador oculto", rank: "—", rankDetail: null };
  }

  try {
    const player = await loadPlayerIdentity(region, participant.puuid);
    return {
      identity: `${player.riotId.gameName}#${player.riotId.tagLine}`,
      ...rankLines(player.ranks, rankKind),
    };
  } catch (error) {
    console.error("Falha ao carregar um jogador da partida", { region, error });
    return { identity: "Dados indisponíveis", rank: "—", rankDetail: null };
  }
}

/** Elo da fila da partida, com PDL e taxa de vitória. Partida sem fila ranqueada mostra um traço. */
function rankLines(
  ranks: PlayerRanks,
  kind: RankKind | null,
): Pick<PlayerLine, "rank" | "rankDetail"> {
  if (kind === null) return { rank: "—", rankDetail: null };
  const ranked = ranks[kind];
  if (!ranked) return { rank: "Sem elo nesta fila", rankDetail: null };
  const games = ranked.wins + ranked.losses;
  return {
    rank: `${eloLabel(ranked)} · ${ranked.leaguePoints} PDL`,
    rankDetail: `${formatPercent(winRate(ranked.wins, games))} · ${ranked.wins}V ${ranked.losses}D`,
  };
}

/**
 * Linha de partidas recentes de um jogador. Bot e jogador oculto não têm histórico consultado, então
 * a linha some para eles.
 */
async function RecentLine({
  region,
  participant,
  queueId,
  champions,
}: {
  readonly region: RegionId;
  readonly participant: LiveParticipant;
  readonly queueId: number;
  readonly champions: Champions;
}) {
  if (participant.bot || participant.puuid === null) return null;

  let text: string;
  try {
    const stats = await loadRecentStats(region, participant.puuid, queueId);
    text = recentLine(stats, champions);
  } catch (error) {
    console.error("Falha ao carregar as partidas recentes de um jogador", { region, error });
    text = "Partidas recentes indisponíveis";
  }
  return <p className="pl-11 text-sm text-mist tabular-nums">{text}</p>;
}

/** Resumo em uma linha: "Ranqueadas recentes (5): 3V 2D · média 6,2/3,1/7,4 · Meio · Ahri (2)". */
function recentLine(stats: PlayerStats, champions: Champions): string {
  if (stats.games === 0) return "Sem partidas ranqueadas recentes nesta fila";

  const parts = [
    `Ranqueadas recentes (${stats.games}): ${stats.wins}V ${stats.games - stats.wins}D`,
  ];
  if (stats.average) parts.push(`média ${formatKda(stats.average)}`);
  if (stats.mainPosition) parts.push(POSITION_LABELS[stats.mainPosition] ?? stats.mainPosition);
  if (stats.topChampion) {
    const name = championLabel(stats.topChampion.championId, champions);
    parts.push(`${name} (${stats.topChampion.games})`);
  }
  return parts.join(" · ");
}

/** K/M/A médio com vírgula decimal, como o português do Brasil escreve: "6,2/3,1/7,4". */
function formatKda(average: KdaAverage): string {
  return [average.kills, average.deaths, average.assists]
    .map((value) => value.toFixed(1).replace(".", ","))
    .join("/");
}

function Row({
  champion,
  championName,
  identity,
  rank,
  rankDetail = null,
  recent = null,
}: {
  readonly champion: ChampionInfo | undefined;
  readonly championName: string;
  readonly identity: string;
  readonly rank: string;
  readonly rankDetail?: string | null;
  readonly recent?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <span className="flex items-center gap-3">
          {champion ? (
            <Image src={champion.icon} alt="" width={32} height={32} className="rounded-sm" />
          ) : (
            <span aria-hidden="true" className="size-8 rounded-sm bg-line" />
          )}
          <span className="text-parchment">{championName}</span>
        </span>
        <span className="min-w-0 truncate text-mist">{identity}</span>
        <span className="text-right text-parchment tabular-nums">
          <span className="block">{rank}</span>
          {rankDetail ? <span className="block text-sm text-mist">{rankDetail}</span> : null}
        </span>
      </div>
      {recent}
    </div>
  );
}

function NotInGame({ profileHref }: { readonly profileHref: string }) {
  return (
    <section aria-labelledby="fora-de-partida" className={sectionClass}>
      <h2 id="fora-de-partida" className={headingClass}>
        Fora de partida
      </h2>
      <p className="mt-4 text-mist">Este jogador não está em uma partida agora.</p>
      <p className="mt-2 text-sm text-mist">
        A consulta fica guardada por 30 segundos. Atualize a página depois de começar uma partida.
      </p>
      <Link href={profileHref} className={`mt-6 ${linkClass}`}>
        Voltar ao perfil
      </Link>
    </section>
  );
}

function LiveGameUnavailable() {
  return (
    <section aria-labelledby="partida-indisponivel" className={sectionClass}>
      <h2 id="partida-indisponivel" className={headingClass}>
        Partida indisponível
      </h2>
      <p className="mt-4 text-mist">A Riot não respondeu agora. Tente de novo em alguns minutos.</p>
    </section>
  );
}
