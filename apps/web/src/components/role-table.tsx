import Image from "next/image";
import Link from "next/link";
import type { ChampionInfo } from "@/lib/ddragon";
import {
  ROLE_LABELS,
  formatPercent,
  formatWilson,
  sampleLabel,
  type StatRow,
} from "@/lib/meta-view";
import { focusRing, panelClass, sectionTitleClass } from "./ui";

interface RoleTableProps {
  readonly role: string;
  /** Já ranqueadas por `groupByRole`. */
  readonly rows: readonly StatRow[];
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  /** Na tier list cada campeão leva à sua página; na página de campeão, não. */
  readonly linkChampions: boolean;
}

const headerClass = "py-2 pr-4 text-right font-normal first:text-left";
const cellClass = "py-2.5 pr-4 text-right tabular-nums text-parchment first:text-left";

/** Verde acima de 52%, vermelho abaixo de 48%: a faixa do meio é empate técnico. */
function winRateClass(winRate: number): string {
  if (winRate >= 0.52) return "text-good";
  if (winRate < 0.48) return "text-bad";
  return "text-parchment";
}

export function RoleTable({ role, rows, champions, linkChampions }: RoleTableProps) {
  const label = ROLE_LABELS[role] ?? role;
  const headingId = `posicao-${role.toLowerCase()}`;

  return (
    <section aria-labelledby={headingId} className={`${panelClass} p-4 sm:p-5`}>
      <h2 id={headingId} className={sectionTitleClass}>
        {label}
      </h2>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[40rem] border-collapse text-sm">
          <caption className="sr-only">Campeões na posição {label}</caption>
          <thead className="border-b border-line text-mist">
            <tr>
              <th scope="col" className={headerClass}>
                #
              </th>
              <th scope="col" className="py-2 pr-4 text-left font-normal">
                Campeão
              </th>
              <th scope="col" className={headerClass}>
                Jogos
              </th>
              <th scope="col" className={headerClass}>
                Vitórias
              </th>
              <th scope="col" className={headerClass}>
                Escolha
              </th>
              <th scope="col" className={headerClass}>
                Wilson
              </th>
              <th scope="col" className={headerClass}>
                Amostra
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              // As linhas já vêm ranqueadas: as de amostra suficiente ficam no início, então a
              // posição na tier list é o índice + 1.
              const sufficient = row.wilsonLower !== null;
              const info = champions.get(row.championId);
              const name = info?.name ?? `Campeão ${row.championId}`;

              const identity = (
                <span className="flex items-center gap-3">
                  {info ? (
                    <Image src={info.icon} alt="" width={32} height={32} className="rounded-md" />
                  ) : (
                    <span aria-hidden="true" className="size-8 rounded-md bg-line" />
                  )}
                  <span className="text-parchment">{name}</span>
                </span>
              );

              return (
                <tr key={row.championId} className="border-b border-line/60 last:border-b-0">
                  <td className={`${cellClass} text-mist`}>{sufficient ? index + 1 : "—"}</td>
                  <td className="py-2.5 pr-4">
                    {linkChampions ? (
                      <Link
                        href={`/meta/${row.championId}`}
                        className={`rounded-sm hover:text-gold-soft ${focusRing}`}
                      >
                        {identity}
                      </Link>
                    ) : (
                      identity
                    )}
                  </td>
                  <td className={cellClass}>{row.games}</td>
                  <td className={`${cellClass} ${winRateClass(row.winRate)}`}>
                    {formatPercent(row.winRate)}
                  </td>
                  <td className={cellClass}>{formatPercent(row.pickRate)}</td>
                  <td className={cellClass}>{formatWilson(row.wilsonLower)}</td>
                  <td className="py-3 pr-4 text-right text-mist first:text-left">
                    {sampleLabel(row)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
