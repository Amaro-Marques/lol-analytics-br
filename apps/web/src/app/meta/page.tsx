import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import type { ReactNode } from "react";
import { REGIONS, regionIn } from "@lol/shared/regions";
import { MIN_SAMPLE_GAMES } from "@lol/shared/stats";
import { PendingPatchNotice, RoleTabs, TIER_STYLE } from "@/components/meta-ui";
import { TierListControls, TierListEmpty } from "@/components/tier-list-controls";
import { TierTable } from "@/components/tier-table";
import { mainClass, pageTitleClass } from "@/components/ui";
import { loadChampionIndex, type ChampionInfo } from "@/lib/ddragon";
import { patchInUse, statsForPatch } from "@/lib/meta";
import { laneSlug, roleFromLane, tierListHref } from "@/lib/meta-routes";
import { championLabel, filterChampionsByQuery, sortTierRows } from "@/lib/tier-list-filter";
import {
  nextSortState,
  parseTierListParams,
  tierListHrefFromPosicao,
  tierListQuery,
  type TierListState,
  type TierSort,
} from "@/lib/tier-list-params";
import {
  groupByRole,
  ROLE_LABELS,
  selectedRole,
  TIER_BANDS,
  TIER_FLOOR_TOOLTIP,
  tierRows,
  type TieredRow,
} from "@/lib/meta-view";
import { getDefaultRegion } from "@/lib/regions";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const region = getDefaultRegion();
  return {
    title: "Tier list | LoL Analytics BR",
    description: `Tier list por posição com taxa de vitória, taxa de escolha e piso (${TIER_FLOOR_TOOLTIP}) ${regionIn(region)}.`,
  };
}

interface MetaPageProps {
  readonly searchParams: Promise<{
    /** Rota curta: top, jg, mid, bot ou sup. */
    lane?: string | string[];
    /** Forma antiga (?posicao=utility), redirecionada para ?lane=. */
    posicao?: string | string[];
    /** Busca pelo nome do campeão, no máximo 40 caracteres. */
    q?: string | string[];
    /** Coluna de ordenação: piso, campeao, vitorias, escolha ou jogos. */
    sort?: string | string[];
    /** Direção: asc ou desc. Sem sort válido, é ignorada. */
    dir?: string | string[];
    /** Coluna que o formulário do celular mostrou. Se `sort` mudou, `dir` volta ao padrão. */
    sortAtual?: string | string[];
  }>;
}

/** Texto de cada faixa da legenda, na ordem de TIER_BANDS. */
const BAND_LABELS = ["10% melhores", "próximos 20%", "próximos 30%", "próximos 25%", "últimos 15%"];

export default async function MetaPage({ searchParams }: MetaPageProps) {
  const params = await searchParams;
  const legacyHref = tierListHrefFromPosicao(params.posicao, parseTierListParams(params));
  if (legacyHref !== undefined) permanentRedirect(legacyHref);

  // Sem Suspense: com fallback, o Next deixa o conteúdo num div hidden e só o revela com
  // JavaScript. Sem JS a tier list não apareceria (CA9). A página espera os dados e devolve o HTML.
  return MetaContent({ searchParams: Promise.resolve(params) });
}

async function MetaContent({ searchParams }: MetaPageProps) {
  // Uma leitura só: o rótulo e as consultas falam da mesma região.
  const region = getDefaultRegion();
  const [params, inUse] = await Promise.all([searchParams, patchInUse(region)]);
  const patch = inUse?.patch ?? null;
  const state = parseTierListParams(params);
  const legacyHref = tierListHrefFromPosicao(params.posicao, state);
  if (legacyHref !== undefined) permanentRedirect(legacyHref);
  const { lane } = params;
  const [rows, champions] = await Promise.all([
    patch === null ? [] : statsForPatch(patch, region),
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
              ? `${REGIONS[region].label}, ainda sem patch com estatísticas`
              : `Patch ${patch}, ranqueada solo/duo ${regionIn(region)}`}
          </p>
          {inUse === null ? null : <PendingPatchNotice inUse={inUse} />}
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
          <FilteredTierList
            role={role}
            rows={tierRows(group.rows)}
            champions={champions}
            state={state}
            tabs={
              <RoleTabs
                label="Posição"
                selected={role}
                tabs={groups.map((item) => ({
                  role: item.role,
                  label: ROLE_LABELS[item.role] ?? item.role,
                  href: tierListHref(
                    item.role,
                    tierListQuery({ q: state.q, sort: state.sort, dir: state.dir }),
                  ),
                }))}
              />
            }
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

/** Busca, abas, status e tabela de uma posição já escolhida. */
function FilteredTierList({
  role,
  rows,
  champions,
  state,
  tabs,
}: {
  readonly role: string;
  readonly rows: readonly TieredRow[];
  readonly champions: ReadonlyMap<number, ChampionInfo>;
  readonly state: TierListState;
  readonly tabs: ReactNode;
}) {
  const roleLabel = ROLE_LABELS[role] ?? role;
  const filtered = sortTierRows(
    filterChampionsByQuery(rows, champions, state.q),
    state.sort,
    state.dir,
    (row) => championLabel(row.championId, champions),
  );
  const clearHref = tierListHref(role, tierListQuery({ sort: state.sort, dir: state.dir }));
  const hrefFor = (column: TierSort) =>
    tierListHref(role, tierListQuery({ q: state.q, ...nextSortState(state, column) }));

  return (
    <>
      <TierListControls
        lane={laneSlug(role)}
        roleLabel={roleLabel}
        q={state.q}
        sort={state.sort}
        dir={state.dir}
        resultCount={filtered.length}
        clearHref={clearHref}
      >
        {tabs}
      </TierListControls>
      {filtered.length === 0 ? (
        <TierListEmpty roleLabel={roleLabel} q={state.q} clearHref={clearHref} />
      ) : (
        <TierTable
          role={role}
          roleLabel={roleLabel}
          rows={filtered}
          champions={champions}
          minSampleGames={MIN_SAMPLE_GAMES}
          sort={state.sort}
          dir={state.dir}
          q={state.q}
          hrefFor={hrefFor}
        />
      )}
    </>
  );
}
