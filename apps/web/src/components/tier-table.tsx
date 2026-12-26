import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import type { ChampionInfo } from "@/lib/ddragon";
import { championLabel } from "@/lib/tier-list-filter";
import {
  formatPercent,
  formatWilson,
  TIER_FLOOR_LABEL,
  TIER_FLOOR_TOOLTIP,
  type TieredRow,
} from "@/lib/meta-view";
import { championHref } from "@/lib/meta-routes";
import {
  ariaSortValue,
  sortControlDescription,
  tierListCaption,
  type SortDir,
  type TierSort,
} from "@/lib/tier-list-params";
import { RateBar, TierBadge } from "./meta-ui";
import { focusRing, panelClass } from "./ui";

interface TierTableProps {
  readonly role: string;
  readonly roleLabel: string;
  /** Já ranqueadas por `tierRows` e, se for o caso, filtradas e reordenadas. */
  readonly rows: readonly TieredRow[];
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  readonly minSampleGames: number;
  readonly sort: TierSort;
  readonly dir: SortDir;
  /** Busca já saneada. Vazia quando a lista não está filtrada. */
  readonly q: string;
  /** Link do cabeçalho: coluna nova na direção padrão, coluna ativa com a direção invertida. */
  readonly hrefFor: (column: TierSort) => string;
}

const thClass = "px-3 font-medium whitespace-nowrap";
/** Cabeçalhos sem link. Nos que ordenam, a altura vem do próprio link, que ocupa a célula. */
const plainThClass = `${thClass} py-2.5`;

/** Cabeçalho que ordena. # e Tier ficam de fora: os dois seguem a mesma ordem do piso. */
function SortLink({
  column,
  sort,
  dir,
  href,
  children,
}: {
  readonly column: TierSort;
  readonly sort: TierSort;
  readonly dir: SortDir;
  readonly href: string;
  readonly children: ReactNode;
}) {
  const active = sort === column;
  return (
    <Link
      href={href}
      scroll={false}
      // O contorno de foco vai para dentro: a tabela rola e cortaria o que passa da borda.
      className="-mx-1.5 inline-flex min-h-11 items-center gap-1 rounded-sm px-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold sm:min-h-9"
    >
      {children}
      <span aria-hidden="true" className={active ? "text-gold" : "text-mist"}>
        {active ? (dir === "asc" ? "▲" : "▼") : "↕"}
      </span>
      <span className="sr-only">{sortControlDescription(column, sort, dir)}</span>
    </Link>
  );
}

function SortHeader({
  column,
  sort,
  dir,
  href,
  className,
  children,
}: {
  readonly column: TierSort;
  readonly sort: TierSort;
  readonly dir: SortDir;
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <th scope="col" aria-sort={ariaSortValue(column, sort, dir)} className={className}>
      <SortLink column={column} sort={sort} dir={dir} href={href}>
        {children}
      </SortLink>
    </th>
  );
}

/**
 * Tier list de uma posição. Os campeões com amostra suficiente vêm primeiro, com tier; os de
 * amostra pequena ficam num grupo à parte, sem tier. Grupo vazio não aparece.
 */
export function TierTable({
  role,
  roleLabel,
  rows,
  champions,
  minSampleGames,
  sort,
  dir,
  q,
  hrefFor,
}: TierTableProps) {
  const ranked = rows.filter((row) => row.tier !== null);
  const small = rows.filter((row) => row.tier === null);

  return (
    <div className={`${panelClass} overflow-x-auto`}>
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{tierListCaption(roleLabel, sort, dir, q)}</caption>
        <thead className="border-b border-line bg-raised/40 text-xs text-mist">
          <tr>
            <th scope="col" className={`${plainThClass} w-12 text-left`}>
              #
            </th>
            <SortHeader
              column="campeao"
              sort={sort}
              dir={dir}
              href={hrefFor("campeao")}
              className={`${thClass} text-left`}
            >
              Campeão
            </SortHeader>
            <th scope="col" className={`${plainThClass} w-14 text-center`}>
              Tier
            </th>
            <SortHeader
              column="vitorias"
              sort={sort}
              dir={dir}
              href={hrefFor("vitorias")}
              className={`${thClass} text-left`}
            >
              Vitórias
            </SortHeader>
            <SortHeader
              column="escolha"
              sort={sort}
              dir={dir}
              href={hrefFor("escolha")}
              className={`${thClass} hidden text-right sm:table-cell`}
            >
              Escolha
            </SortHeader>
            <SortHeader
              column="jogos"
              sort={sort}
              dir={dir}
              href={hrefFor("jogos")}
              className={`${thClass} hidden text-right md:table-cell`}
            >
              Jogos
            </SortHeader>
            <th
              scope="col"
              aria-sort={ariaSortValue("piso", sort, dir)}
              aria-label={`${TIER_FLOOR_LABEL}: ${TIER_FLOOR_TOOLTIP}`}
              className={`${thClass} hidden text-right lg:table-cell`}
            >
              <SortLink column="piso" sort={sort} dir={dir} href={hrefFor("piso")}>
                <abbr title={TIER_FLOOR_TOOLTIP} className="no-underline">
                  {TIER_FLOOR_LABEL}
                </abbr>
              </SortLink>
            </th>
          </tr>
        </thead>

        {ranked.length > 0 ? (
          <tbody>
            {ranked.map((row) => (
              <TierRow
                key={row.championId}
                row={row}
                role={role}
                champions={champions}
                showFloor={sort === "piso"}
              />
            ))}
          </tbody>
        ) : null}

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
              <TierRow
                key={row.championId}
                row={row}
                role={role}
                champions={champions}
                showFloor={sort === "piso"}
              />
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
  showFloor,
}: {
  readonly row: TieredRow;
  readonly role: string;
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  /** A ordem é o piso: abaixo de lg, sem a coluna dele, o valor vai junto da taxa de vitória. */
  readonly showFloor: boolean;
}) {
  const info = champions.get(row.championId);
  const name = championLabel(row.championId, champions);
  const cell = "px-3 py-2 text-right tabular-nums";

  return (
    <tr className="border-b border-line/60 last:border-b-0 hover:bg-raised/40">
      <td className={`${cell} text-left text-mist`}>{row.rank ?? "—"}</td>
      <td className="px-3 py-2">
        <Link
          href={championHref(row.championId, info, role)}
          className={`group relative -my-1 flex min-h-11 w-fit items-center gap-3 rounded-sm sm:my-0 sm:min-h-0 ${focusRing}`}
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
        {showFloor && row.wilsonLower !== null ? (
          <span className="block text-xs whitespace-nowrap text-mist tabular-nums lg:hidden">
            {TIER_FLOOR_LABEL} {formatWilson(row.wilsonLower)}
          </span>
        ) : null}
      </td>
      <td className={`${cell} hidden text-parchment sm:table-cell`}>
        {formatPercent(row.pickRate)}
      </td>
      <td className={`${cell} hidden text-parchment md:table-cell`}>{row.games}</td>
      <td className={`${cell} hidden text-mist lg:table-cell`}>{formatWilson(row.wilsonLower)}</td>
    </tr>
  );
}
