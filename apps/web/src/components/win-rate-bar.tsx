import { winRateTone } from "@/lib/live-insights";
import { formatPercent } from "@/lib/meta-view";
import { winRate } from "@/lib/profile";
import { TONE_FILL, TONE_TEXT } from "./status-style";

/**
 * Taxa de vitória com barra, percentual e placar. Verde a partir de 53%, vermelho abaixo de 47%
 * (com 10 jogos ou mais); a barra é decorativa, o texto carrega o número.
 */
export function WinRateBar({
  wins,
  losses,
  size = "sm",
}: {
  readonly wins: number;
  readonly losses: number;
  readonly size?: "sm" | "md";
}) {
  const games = wins + losses;
  const rate = winRate(wins, games);
  const tone = winRateTone(wins, games);
  const md = size === "md";

  return (
    <span
      className={`flex items-center gap-2 whitespace-nowrap tabular-nums ${md ? "text-sm" : "text-xs"}`}
    >
      <span
        aria-hidden="true"
        className={`overflow-hidden rounded-full bg-line ${md ? "h-2 w-24" : "h-1.5 w-12"}`}
      >
        <span className={`block h-full ${TONE_FILL[tone]}`} style={{ width: `${rate * 100}%` }} />
      </span>
      <span className={`font-semibold ${TONE_TEXT[tone]}`}>{formatPercent(rate)}</span>
      <span className="text-mist">
        {wins}V {losses}D
      </span>
    </span>
  );
}
