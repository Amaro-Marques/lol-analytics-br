import Image from "next/image";
import Link from "next/link";
import type { ChampionInfo } from "@/lib/ddragon";
import {
  formatPercent,
  formatWilson,
  TIER_FLOOR_LABEL,
  TIER_FLOOR_TOOLTIP,
  type TieredRow,
} from "@/lib/meta-view";
import { championHref } from "@/lib/meta-routes";
import { RateBar, TierBadge } from "./meta-ui";
import { focusRing, panelClass } from "./ui";

interface TierTableProps {
  readonly role: string;
  readonly roleLabel: string;
  /** Já ranqueadas por `tierRows`: as de amostra suficiente vêm primeiro. */
  readonly rows: readonly TieredRow[];
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  readonly minSampleGames: number;
}

const thClass = "px-3 py-2.5 font-medium whitespace-nowrap";

/**
 * Tier list de uma posição. Os campeões com amostra suficiente vêm primeiro, com tier; os de
 * amostra pequena ficam num grupo à parte, sem tier.
 */
export function TierTable({ role, roleLabel, rows, champions, minSampleGames }: TierTableProps) {
  const ranked = rows.filter((row) => row.tier !== null);
  const small = rows.filter((row) => row.tier === null);

  return (
    <div className={`${panelClass} overflow-x-auto`}>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">
          Tier list de {roleLabel}, ordenada pelo piso ({TIER_FLOOR_TOOLTIP})
        </caption>
        <thead className="border-b border-line bg-raised/40 text-xs text-mist">
          <tr>
            <th scope="col" className={`${thClass} w-12 text-left`}>
              #
            </th>
            <th scope="col" className={`${thClass} text-left`}>
              Campeão
            </th>
            <th scope="col" className={`${thClass} w-14 text-center`}>
              Tier
            </th>
            <th scope="col" className={`${thClass} text-left`}>
              Vitórias
            </th>
            <th scope="col" className={`${thClass} hidden text-right sm:table-cell`}>
              Escolha
            </th>
            <th scope="col" className={`${thClass} hidden text-right md:table-cell`}>
              Jogos
            </th>
            <th
              scope="col"
              aria-label={`${TIER_FLOOR_LABEL}: ${TIER_FLOOR_TOOLTIP}`}
              className={`${thClass} hidden text-right lg:table-cell`}
            >
              <abbr title={TIER_FLOOR_TOOLTIP} className="no-underline">
                {TIER_FLOOR_LABEL}
              </abbr>
            </th>
          </tr>
        </thead>

        <tbody>
          {ranked.map((row) => (
            <TierRow key={row.championId} row={row} role={role} champions={champions} />
          ))}
        </tbody>

        {small.length > 0 ? (
          <tbody>
            <tr className="border-t border-line bg-raised/30">
              <th
                scope="rowgroup"
                colSpan={7}
                className="px-3 py-2 text-left text-xs font-medium text-mist"
              >
                Amostra pequena: menos de {minSampleGames} jogos no patch, sem tier
              </th>
            </tr>
            {small.map((row) => (
              <TierRow key={row.championId} row={row} role={role} champions={champions} />
            ))}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}

function TierRow({
  row,
  role,
  champions,
}: {
  readonly row: TieredRow;
  readonly role: string;
  readonly champions: ReadonlyMap<number, ChampionInfo>;
}) {
  const info = champions.get(row.championId);
  const name = info?.name ?? `Campeão ${row.championId}`;
  const cell = "px-3 py-2 text-right tabular-nums";

  return (
    <tr className="border-b border-line/60 last:border-b-0 hover:bg-raised/40">
      <td className={`${cell} text-left text-mist`}>{row.rank ?? "—"}</td>
      <td className="px-3 py-2">
        <Link
          href={championHref(row.championId, info, role)}
          className={`group flex w-fit items-center gap-3 rounded-sm ${focusRing}`}
        >
          {info ? (
            <Image src={info.icon} alt="" width={36} height={36} className="rounded-md" />
          ) : (
            <span aria-hidden="true" className="size-9 rounded-md bg-line" />
          )}
          <span className="flex flex-col">
            <span className="font-semibold text-parchment group-hover:text-gold-soft">{name}</span>
            <span className="text-xs whitespace-nowrap text-mist tabular-nums md:hidden">
              {row.games} jogos
            </span>
          </span>
        </Link>
      </td>
      <td className="px-3 py-2 text-center">
        <TierBadge tier={row.tier} />
      </td>
      <td className="px-3 py-2">
        <RateBar winRate={row.winRate} games={row.games} barOnMobile={false} />
      </td>
      <td className={`${cell} hidden text-parchment sm:table-cell`}>
        {formatPercent(row.pickRate)}
      </td>
      <td className={`${cell} hidden text-parchment md:table-cell`}>{row.games}</td>
      <td className={`${cell} hidden text-mist lg:table-cell`}>{formatWilson(row.wilsonLower)}</td>
    </tr>
  );
}
