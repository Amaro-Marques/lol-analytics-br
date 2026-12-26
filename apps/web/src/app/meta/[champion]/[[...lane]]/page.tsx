import { regionIn } from "@lol/shared/regions";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { Suspense } from "react";
import { type BuildHref, ChampionBuilds } from "@/components/champion-build";
import { ChampionPageLoading } from "@/components/page-loading";
import { PendingPatchNotice, RateBar, RoleTabs, TierBadge } from "@/components/meta-ui";
import {
  linkClass,
  mainBaseClass,
  panelClass,
  sectionTitleClass,
  textTargetClass,
} from "@/components/ui";
import {
  loadChampionAbilities,
  loadChampionIndex,
  loadItemIndex,
  loadRuneTrees,
  loadSpellIndex,
  runeIndexFrom,
  type ChampionInfo,
} from "@/lib/ddragon";
import { buildsForChampion, patchInUse, statsForPatch } from "@/lib/meta";
import {
  championHref,
  laneSlug,
  resolveChampion,
  roleFromLane,
  tierListHref,
} from "@/lib/meta-routes";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import {
  championBuildsFrom,
  championSkillsFrom,
  type BuildSort,
  DEFAULT_BUILD_SORT,
  formatPercent,
  parseBuildSort,
  ROLE_LABELS,
  ROLE_ORDER,
  selectedBuild,
  tierRows,
  visibleBuilds,
} from "@/lib/meta-view";
import { getDefaultRegion } from "@/lib/regions";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

interface ChampionPageProps {
  /** `champion` é o nome ("nami") ou o id da Riot; `lane`, a rota opcional ("sup"). */
  readonly params: Promise<{ readonly champion: string; readonly lane?: readonly string[] }>;
  readonly searchParams: Promise<{
    /** Forma antiga da rota (?posicao=utility): redirecionada para /meta/{campeão}/{rota}. */
    posicao?: string | string[];
    build?: string | string[];
    ordem?: string | string[];
  }>;
}

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** A query que a página de campeão mantém: a build e a ordem escolhidas. */
function championQuery(sort: BuildSort, build: string | undefined): URLSearchParams {
  const query = new URLSearchParams();
  if (sort !== DEFAULT_BUILD_SORT) query.set("ordem", sort);
  if (build !== undefined) query.set("build", build);
  return query;
}

function isUnknownLane(lane: readonly string[] | undefined): boolean {
  if (lane === undefined) return false;
  return lane.length > 1 || (lane[0] !== undefined && roleFromLane(lane[0]) === undefined);
}

export async function generateMetadata({ params }: ChampionPageProps): Promise<Metadata> {
  const { champion: param, lane } = await params;
  // Os mesmos casos em que a página responde 404.
  if (isUnknownLane(lane)) return NOT_FOUND_METADATA;
  const region = getDefaultRegion();
  const patch = (await patchInUse(region))?.patch;
  if (patch === undefined) return NOT_FOUND_METADATA;
  const champions = await loadChampionIndex(patch);
  const resolved = resolveChampion(param, champions);
  if (resolved === null && champions.size > 0) return NOT_FOUND_METADATA;
  const name =
    (resolved === null ? undefined : champions.get(resolved.id)?.name) ?? `Campeão ${param}`;
  const role = roleFromLane(lane?.[0]);
  const where = role === undefined ? "" : ` no ${ROLE_LABELS[role] ?? role}`;

  return {
    title: `${name}${where}: build, runas e tier | LoL Analytics BR`,
    description: `Runas, itens, feitiços, ordem de habilidades e tier de ${name}${where} ${regionIn(region)}.`,
  };
}

export default async function ChampionPage({ params, searchParams }: ChampionPageProps) {
  const { champion: param, lane } = await params;
  // Rota a mais, ou desconhecida, é 404: não depende de banco.
  if (isUnknownLane(lane)) notFound();
  const laneParam = lane?.[0];

  // O campeão é resolvido antes do Suspense: depois que o esqueleto começa a ser enviado o status
  // já é 200, e um nome que não existe precisa responder 404. São duas leituras com cache.
  // Uma leitura só: o rótulo e as consultas falam da mesma região.
  const region = getDefaultRegion();
  const inUse = await patchInUse(region);
  if (inUse === null) notFound();
  // O índice de campeões traduz o nome da URL no id.
  const champions = await loadChampionIndex(inUse.patch);
  const resolved = resolveChampion(param, champions);
  if (resolved === null) {
    // Índice vazio é o Data Dragon fora, e não dá para saber se o nome existe: vira a página de
    // erro. Um 404 aqui diria que o campeão não existe.
    if (champions.size === 0) throw new Error("Índice de campeões indisponível");
    notFound();
  }

  // Endereço canônico: nome do campeão e rota curta. Apelidos, ids e ?posicao= são redirecionados
  // de vez (308), também antes do Suspense e sem olhar as partidas (ADR 046).
  const { posicao, build, ordem } = await searchParams;
  const requestedRole = roleFromLane(laneParam ?? single(posicao));
  const canonicalLane = requestedRole === undefined ? undefined : laneSlug(requestedRole);
  const sort = parseBuildSort(single(ordem));
  const buildParam = single(build);
  if (param !== resolved.slug || posicao !== undefined || laneParam !== canonicalLane) {
    permanentRedirect(
      championHref(
        resolved.id,
        champions.get(resolved.id),
        requestedRole,
        championQuery(sort, buildParam),
      ),
    );
  }

  return (
    <Suspense fallback={<ChampionPageLoading />}>
      <ChampionContent
        championId={resolved.id}
        requestedRole={requestedRole}
        sort={sort}
        buildParam={buildParam}
        region={region}
        inUse={inUse}
        champions={champions}
      />
    </Suspense>
  );
}

interface ChampionContentProps {
  readonly championId: number;
  readonly requestedRole: string | undefined;
  readonly sort: BuildSort;
  readonly buildParam: string | undefined;
  readonly region: ReturnType<typeof getDefaultRegion>;
  readonly inUse: NonNullable<Awaited<ReturnType<typeof patchInUse>>>;
  readonly champions: ReadonlyMap<number, ChampionInfo>;
}

async function ChampionContent({
  championId,
  requestedRole,
  sort,
  buildParam,
  region,
  inUse,
  champions,
}: ChampionContentProps) {
  const { patch } = inUse;
  const info: ChampionInfo | undefined = champions.get(championId);

  const [allRows, buildRows, abilities, items, trees, spells] = await Promise.all([
    statsForPatch(patch, region),
    buildsForChampion(championId, patch, region),
    info === undefined ? [] : loadChampionAbilities(patch, info.ddragonId),
    loadItemIndex(patch),
    loadRuneTrees(patch),
    loadSpellIndex(patch),
  ]);
  const runes = runeIndexFrom(trees);

  // Posições do campeão, na ordem do jogo. A aba aberta é a da URL ou a mais jogada.
  const roleOrder: readonly string[] = ROLE_ORDER;
  const ownRows = allRows
    .filter((row) => row.championId === championId)
    .toSorted((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));
  if (ownRows.length === 0) notFound();
  const mostPlayed = ownRows.toSorted((a, b) => b.games - a.games)[0]?.role ?? "";
  const roleAvailable =
    requestedRole !== undefined && ownRows.some((row) => row.role === requestedRole);
  const role = roleAvailable ? requestedRole : mostPlayed;

  // Uma rota sem dados do campeão volta para a mais jogada. Depende das partidas, que mudam: aqui o
  // esqueleto já foi enviado, e não é redirecionamento fixo, que o navegador guardaria.
  if (requestedRole !== undefined && !roleAvailable) {
    redirect(championHref(championId, info, undefined, championQuery(sort, undefined)));
  }

  const roleRows = tierRows(allRows.filter((row) => row.role === role));
  const current = roleRows.find((row) => row.championId === championId);
  if (current === undefined) notFound();
  const rankedCount = roleRows.filter((row) => row.rank !== null).length;
  const totalGames = ownRows.reduce((sum, row) => sum + row.games, 0);

  const name = info?.name ?? `Campeão ${championId}`;
  const roleLabel = ROLE_LABELS[role] ?? role;
  const roleOptions = buildRows.filter((option) => option.role === role);
  const { builds, smallSample } = visibleBuilds(
    championBuildsFrom(roleOptions, current.games),
    sort,
  );
  const skills = championSkillsFrom(roleOptions);
  const selected = selectedBuild(builds, buildParam);
  // Os links da página levam sempre a rota, para a escolha de build não perder a posição.
  const hrefFor: BuildHref = ({ sort: nextSort, build }) =>
    championHref(championId, info, role, championQuery(nextSort, build));

  return (
    <main id="conteudo" className={`${mainBaseClass} gap-6`}>
      <header className="relative isolate overflow-hidden rounded-xl border border-line bg-panel">
        {info ? (
          <Image
            src={info.splash}
            alt=""
            fill
            priority
            fetchPriority="high"
            sizes="(min-width: 80rem) 78rem, 100vw"
            className="-z-20 object-cover object-[center_25%] opacity-45"
          />
        ) : null}
        {/* Escurece a arte do lado do texto, para o nome e os números terem contraste. */}
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-linear-to-r from-panel from-30% via-panel/80 to-panel/20"
        />
        <div className="flex flex-wrap items-end gap-x-6 gap-y-5 p-5 sm:p-8">
          {info ? (
            <Image
              src={info.icon}
              alt=""
              width={96}
              height={96}
              priority
              className="rounded-xl border-2 border-gold/60"
            />
          ) : null}
          <div className="min-w-0">
            <nav aria-label="Caminho" className="text-sm text-mist">
              <Link href={tierListHref(role)} className={`${linkClass} ${textTargetClass}`}>
                Tier list de {roleLabel}
              </Link>
            </nav>
            <h1 className="mt-2 font-display text-4xl font-bold text-parchment sm:text-5xl">
              {name}
            </h1>
            {info ? <p className="text-mist first-letter:uppercase">{info.title}</p> : null}
            <p className="mt-1 text-sm text-mist">
              Patch {patch}, ranqueada solo/duo {regionIn(region)}
            </p>
            <PendingPatchNotice inUse={inUse} />
          </div>
          <div className="flex items-center gap-3 sm:ml-auto">
            <TierBadge tier={current.tier} size="lg" />
            <p className="text-sm leading-snug text-mist">
              {current.rank === null ? (
                <>
                  Amostra pequena
                  <br />
                  no {roleLabel}
                </>
              ) : (
                <>
                  <span className="font-display text-2xl font-semibold text-parchment">
                    {current.rank}º
                  </span>{" "}
                  de {rankedCount}
                  <br />
                  no {roleLabel}
                </>
              )}
            </p>
          </div>
        </div>
      </header>

      {ownRows.length > 1 ? (
        <RoleTabs
          label={`Posições de ${name}`}
          selected={role}
          tabs={ownRows.map((row) => ({
            role: row.role,
            label: ROLE_LABELS[row.role] ?? row.role,
            href: championHref(championId, info, row.role),
            detail: formatPercent(row.games / totalGames),
          }))}
        />
      ) : null}

      <section aria-labelledby="numeros" className={`${panelClass} p-4 sm:p-5`}>
        <h2 id="numeros" className="sr-only">
          Números de {name} no {roleLabel}
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-mist">Vitórias</dt>
            <dd className="mt-1">
              <RateBar winRate={current.winRate} games={current.games} size="md" />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-mist">Escolha no {roleLabel}</dt>
            <dd className="mt-1 text-base font-semibold text-parchment tabular-nums">
              {formatPercent(current.pickRate)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-mist">Jogos no patch</dt>
            <dd className="mt-1 text-base font-semibold text-parchment tabular-nums">
              {current.games}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-mist">Vitórias e derrotas</dt>
            <dd className="mt-1 text-base text-parchment tabular-nums">
              {current.wins}V {current.games - current.wins}D
            </dd>
          </div>
        </dl>
      </section>

      {selected === undefined ? (
        <section
          aria-labelledby="sem-build"
          className="rounded-xl border border-dashed border-line p-6"
        >
          <h2 id="sem-build" className={sectionTitleClass}>
            Build ainda não calculada
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-mist">
            Runas, itens e feitiços deste patch aparecem depois da próxima agregação do worker, que
            roda a cada hora.
          </p>
        </section>
      ) : (
        <ChampionBuilds
          builds={builds}
          selected={selected}
          smallSample={smallSample}
          sort={sort}
          hrefFor={hrefFor}
          skills={skills}
          abilities={abilities}
          championTags={info?.tags ?? []}
          items={items}
          runes={runes}
          spells={spells}
          trees={trees}
        />
      )}
    </main>
  );
}
