import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { Suspense } from "react";
import { MIN_SAMPLE_GAMES } from "@lol/shared/stats";
import { RoleTabs, TIER_STYLE } from "@/components/meta-ui";
import { MetaPageLoading } from "@/components/page-loading";
import { TierTable } from "@/components/tier-table";
import { mainClass, pageTitleClass } from "@/components/ui";
import { loadChampionIndex, type ChampionInfo } from "@/lib/ddragon";
import { latestPatch, statsForPatch } from "@/lib/meta";
import { roleFromLane, tierListHref } from "@/lib/meta-routes";
import {
  groupByRole,
  ROLE_LABELS,
  selectedRole,
  TIER_BANDS,
  TIER_FLOOR_TOOLTIP,
  tierRows,
} from "@/lib/meta-view";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tier list | LoL Analytics BR",
  description: `Tier list por posição com taxa de vitória, taxa de escolha e piso (${TIER_FLOOR_TOOLTIP}) no Brasil.`,
};

interface MetaPageProps {
  readonly searchParams: Promise<{
    /** Rota curta: top, jg, mid, bot ou sup. */
    lane?: string | string[];
    /** Forma antiga (?posicao=utility), redirecionada para ?lane=. */
    posicao?: string | string[];
  }>;
}

/** Texto de cada faixa da legenda, na ordem de TIER_BANDS. */
const BAND_LABELS = ["10% melhores", "próximos 20%", "próximos 30%", "próximos 25%", "últimos 15%"];

export default async function MetaPage({ searchParams }: MetaPageProps) {
  const { posicao } = await searchParams;
  const legacyRole = roleFromLane(typeof posicao === "string" ? posicao : undefined);
  if (legacyRole !== undefined) permanentRedirect(tierListHref(legacyRole));

  return (
    <Suspense fallback={<MetaPageLoading />}>
      <MetaContent searchParams={searchParams} />
    </Suspense>
  );
}

async function MetaContent({ searchParams }: MetaPageProps) {
  const [{ lane, posicao }, patch] = await Promise.all([searchParams, latestPatch()]);
  const legacyRole = roleFromLane(typeof posicao === "string" ? posicao : undefined);
  if (legacyRole !== undefined) permanentRedirect(tierListHref(legacyRole));
  const [rows, champions] = await Promise.all([
    patch === null ? [] : statsForPatch(patch),
    patch === null ? Promise.resolve(new Map<number, ChampionInfo>()) : loadChampionIndex(patch),
  ]);
  const groups = groupByRole(rows);
  const role = selectedRole(
    roleFromLane(typeof lane === "string" ? lane : undefined),
    groups.map((group) => group.role),
  );
  const group = groups.find((item) => item.role === role);

  return (
    <main id="conteudo" className={`${mainClass} gap-6`}>
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className={pageTitleClass}>Tier list</h1>
          <p className="mt-2 text-mist">
            {patch === null
              ? "Brasil, ainda sem patch com estatísticas"
              : `Patch ${patch}, ranqueada solo/duo no Brasil`}
          </p>
        </div>
        <dl
          className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-mist"
          aria-label="Legenda dos tiers"
        >
          {TIER_BANDS.map((band, index) => (
            <div key={band.tier} className="flex items-center gap-1.5">
              <dt
                className={`grid size-5 place-items-center rounded border font-display text-xs font-bold ${TIER_STYLE[band.tier]}`}
              >
                {band.tier}
              </dt>
              <dd>{BAND_LABELS[index]}</dd>
            </div>
          ))}
        </dl>
      </header>

      {group === undefined || role === undefined ? (
        <div className="rounded-xl border border-dashed border-line p-6">
          <p className="text-parchment">Ainda não há estatísticas agregadas para esta região.</p>
          <p className="mt-1 text-sm text-mist">
            Quando a agregação do worker rodar, a tier list aparece aqui.
          </p>
        </div>
      ) : (
        <>
          <RoleTabs
            label="Posição"
            selected={role}
            tabs={groups.map((item) => ({
              role: item.role,
              label: ROLE_LABELS[item.role] ?? item.role,
              href: tierListHref(item.role),
            }))}
          />
          <TierTable
            role={role}
            roleLabel={ROLE_LABELS[role] ?? role}
            rows={tierRows(group.rows)}
            champions={champions}
            minSampleGames={MIN_SAMPLE_GAMES}
          />
          <p className="max-w-3xl text-sm leading-relaxed text-mist">
            O tier vem da posição no ranking do piso ({TIER_FLOOR_TOOLTIP}), que desconta a
            incerteza de amostras pequenas: 60% de vitórias em 20 jogos pesa menos que 54% em 2.000.
            Vitórias em verde a partir de 52% e em vermelho abaixo de 48%.
          </p>
        </>
      )}
    </main>
  );
}
