import type { ReactNode } from "react";
import { formatCompact, formatDecimal } from "@/lib/labels";
import type { MasteryEntry, PlayerStats } from "@/lib/live-game";
import { ResultsStrip } from "./player-tags";

export const RECENT_MATCHES_UNAVAILABLE = "Partidas recentes indisponíveis agora";
export const MASTERY_UNAVAILABLE = "Maestria indisponível agora";
export const STATS_UNAVAILABLE = "Estatísticas indisponíveis agora.";

export function bothInsightsUnavailable(
  statsUnavailable: boolean,
  masteryUnavailable: boolean,
): boolean {
  return statsUnavailable && masteryUnavailable;
}

/** Aviso conjunto, igual ao da tela quando as duas partes falham. */
export function CombinedInsightsUnavailable() {
  return <p className="mt-2.5 text-xs text-mist">{STATS_UNAVAILABLE}</p>;
}

/** Linha de partidas recentes e maestria. Falha de uma parte avisa; campeão sem maestria não. */
export function RecentLine({
  stats,
  mastery,
  statsUnavailable = false,
  masteryUnavailable = false,
}: {
  readonly stats: PlayerStats | null;
  readonly mastery: MasteryEntry | null;
  readonly statsUnavailable?: boolean;
  readonly masteryUnavailable?: boolean;
}) {
  const items: ReactNode[] = [];
  if (statsUnavailable) {
    items.push(<span key="stats-unavailable">{RECENT_MATCHES_UNAVAILABLE}</span>);
  } else if (stats !== null && stats.games > 0) {
    items.push(<ResultsStrip key="results" results={stats.results} />);
    if (stats.average) {
      items.push(
        <span key="kda">
          KDA {formatDecimal(stats.average.kills)}/{formatDecimal(stats.average.deaths)}/
          {formatDecimal(stats.average.assists)}
        </span>,
      );
    }
    if (stats.csPerMinute !== null) {
      items.push(<span key="cs">{formatDecimal(stats.csPerMinute)} farm/min</span>);
    }
  } else if (stats !== null) {
    items.push(<span key="none">Sem ranqueadas recentes nesta fila</span>);
  }
  if (masteryUnavailable) {
    items.push(<span key="mastery-unavailable">{MASTERY_UNAVAILABLE}</span>);
  } else if (mastery !== null) {
    items.push(
      <span key="mastery">
        Maestria {mastery.level} ({formatCompact(mastery.points)} pts)
      </span>,
    );
  }
  if (items.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-mist tabular-nums">
      {items}
    </div>
  );
}
