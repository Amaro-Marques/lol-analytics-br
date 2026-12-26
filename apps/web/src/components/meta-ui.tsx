import Link from "next/link";
import type { ReactNode } from "react";
import type { PatchInUse } from "@/lib/meta";
import { formatPercent, metaWinRateTone, type Tier } from "@/lib/meta-view";
import { ScrollingNav } from "./scrolling-nav";
import { TONE_FILL, TONE_TEXT } from "./status-style";
import { focusRing } from "./ui";

/** S em dourado, A em verde, B em azul, C apagado e D em vermelho: a mesma leitura das marcas. */
export const TIER_STYLE: Readonly<Record<Tier, string>> = {
  S: "border-gold/50 bg-gold/15 text-gold-soft",
  A: "border-good/40 bg-good/10 text-good",
  B: "border-neutral/35 bg-neutral/10 text-neutral",
  C: "border-line bg-raised text-mist",
  D: "border-bad/40 bg-bad/10 text-bad",
};

/** Diz qual patch está na tela quando o mais novo ainda não tem amostra. */
export function PendingPatchNotice({ inUse }: { readonly inUse: PatchInUse }) {
  if (inUse.pending === null) return null;
  return (
    <p className="mt-1 text-sm text-mist">
      {`O patch ${inUse.pending} já saiu. Mostramos o ${inUse.patch} até haver partidas suficientes.`}
    </p>
  );
}

/** Selo do tier. Sem tier (amostra pequena), mostra um traço. */
export function TierBadge({
  tier,
  size = "sm",
}: {
  readonly tier: Tier | null;
  readonly size?: "sm" | "lg";
}) {
  const box = size === "lg" ? "size-12 rounded-lg text-2xl" : "size-7 rounded-md text-sm";
  if (tier === null) {
    return (
      <span className={`inline-grid place-items-center text-mist ${box}`}>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Sem tier</span>
      </span>
    );
  }
  return (
    <span
      className={`inline-grid shrink-0 place-items-center border font-display font-bold ${box} ${TIER_STYLE[tier]}`}
    >
      <span className="sr-only">Tier </span>
      {tier}
    </span>
  );
}

/**
 * Taxa de vitória com barra e marca nos 50%. A cor segue `metaWinRateTone`; a barra é decorativa e
 * o texto carrega o número.
 */
export function RateBar({
  winRate,
  games,
  size = "sm",
  barOnMobile = true,
}: {
  readonly winRate: number;
  readonly games: number;
  readonly size?: "sm" | "md";
  /** Em tabelas apertadas, a barra some no celular e fica só o percentual. */
  readonly barOnMobile?: boolean;
}) {
  const tone = metaWinRateTone(winRate, games);
  const md = size === "md";
  return (
    <span className={`flex items-center gap-2 tabular-nums ${md ? "text-base" : "text-sm"}`}>
      <span
        aria-hidden="true"
        className={`relative overflow-hidden rounded-full bg-line ${md ? "h-2 w-28" : "h-1.5 w-16"} ${barOnMobile ? "" : "hidden sm:block"}`}
      >
        <span
          className={`block h-full ${TONE_FILL[tone]}`}
          style={{ width: `${Math.min(1, Math.max(0, winRate)) * 100}%` }}
        />
        <span className="absolute inset-y-0 left-1/2 w-px bg-ink/80" />
      </span>
      <span className={`font-semibold ${TONE_TEXT[tone]}`}>{formatPercent(winRate)}</span>
    </span>
  );
}

/** Rota de cada posição sobre o contorno do mapa: topo, selva, meio, atirador e suporte. */
const ROLE_PATHS: Readonly<Record<string, ReactNode>> = {
  TOP: <path d="M2 14V2h12" />,
  MIDDLE: <path d="M2.5 13.5l11-11" />,
  BOTTOM: <path d="M2 14h12V2" />,
  JUNGLE: (
    <>
      <path d="M5 4.5l1.5 3-1.5 3" />
      <path d="M11 5.5l-1.5 3 1.5 3" />
    </>
  ),
  UTILITY: (
    <>
      <path d="M8 3.5v9" />
      <path d="M3.5 8h9" />
    </>
  ),
};

/** Contorno do mapa e a rota em destaque, para reconhecer a posição de relance. */
export function RoleIcon({
  role,
  className = "size-4",
}: {
  readonly role: string;
  readonly className?: string;
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect x="1.5" y="1.5" width="13" height="13" rx="2" strokeOpacity="0.3" />
      <g strokeWidth="2">{ROLE_PATHS[role]}</g>
    </svg>
  );
}

export interface RoleTab {
  readonly role: string;
  readonly label: string;
  readonly href: string;
  /** Texto curto ao lado do rótulo, ex.: número de campeões ou de jogos. */
  readonly detail?: string;
}

/** Abas de posição. São links (a posição fica na URL), então funcionam sem JavaScript. */
export function RoleTabs({
  tabs,
  selected,
  label,
}: {
  readonly tabs: readonly RoleTab[];
  readonly selected: string;
  readonly label: string;
}) {
  return (
    <ScrollingNav
      label={label}
      selected={selected}
      className="-mx-4 overflow-x-auto px-4 [scrollbar-width:thin] sm:mx-0 sm:px-0"
    >
      <ul className="flex w-max gap-1 rounded-lg border border-line bg-panel p-1">
        {tabs.map((tab) => {
          const active = tab.role === selected;
          return (
            <li key={tab.role}>
              <Link
                href={tab.href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-sm sm:min-h-0 font-semibold whitespace-nowrap ${
                  active
                    ? "bg-raised text-parchment shadow-[inset_0_-2px_0_var(--color-gold)]"
                    : "text-mist hover:bg-raised/60 hover:text-parchment"
                } ${focusRing}`}
              >
                <RoleIcon role={tab.role} className={`size-4 ${active ? "text-gold" : ""}`} />
                {tab.label}
                {tab.detail ? (
                  <span className="font-normal text-mist tabular-nums">{tab.detail}</span>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </ScrollingNav>
  );
}
