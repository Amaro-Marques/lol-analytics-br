import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type BuildHref, ChampionBuilds } from "@/components/champion-build";
import { RateBar, RoleTabs, TierBadge } from "@/components/meta-ui";
import { linkClass, mainBaseClass, panelClass, sectionTitleClass } from "@/components/ui";
import {
  loadChampionAbilities,
  loadChampionIndex,
  loadItemIndex,
  loadRuneTrees,
  loadSpellIndex,
  runeIndexFrom,
  type ChampionInfo,
} from "@/lib/ddragon";
import { buildsForChampion, latestPatch, statsForPatch } from "@/lib/meta";
import {
  championBuildsFrom,
  championSkillsFrom,
  DEFAULT_BUILD_SORT,
  formatPercent,
  parseBuildSort,
  ROLE_LABELS,
  ROLE_ORDER,
  selectedBuild,
  selectedRole,
  tierRows,
  visibleBuilds,
} from "@/lib/meta-view";

/** Renderiza por requisição; as consultas ao banco têm cache de uma hora em lib/meta.ts. */
export const dynamic = "force-dynamic";

interface ChampionPageProps {
  readonly params: Promise<{ readonly championId: string }>;
  readonly searchParams: Promise<{
    posicao?: string | string[];
    build?: string | string[];
    ordem?: string | string[];
  }>;
}

/** Aceita só inteiros positivos com até seis dígitos; qualquer outra coisa vira 404. */
function parseChampionId(raw: string): number | null {
  return /^\d{1,6}$/.test(raw) ? Number(raw) : null;
}

export async function generateMetadata({ params }: ChampionPageProps): Promise<Metadata> {
  const { championId: raw } = await params;
  const championId = parseChampionId(raw);
  const patch = await latestPatch();
  const info =
    championId !== null && patch !== null
      ? (await loadChampionIndex(patch)).get(championId)
      : undefined;
  const name = info?.name ?? `Campeão ${raw}`;

  return {
    title: `${name}: build, runas e tier | LoL Analytics BR`,
    description: `Runas, itens, feitiços, taxa de vitória e tier de ${name} por posição no Brasil.`,
  };
}

export default async function ChampionPage({ params, searchParams }: ChampionPageProps) {
  const [{ championId: raw }, { posicao, build: buildParam, ordem }] = await Promise.all([
    params,
    searchParams,
  ]);
  const championId = parseChampionId(raw);
  if (championId === null) notFound();

  const patch = await latestPatch();
  if (patch === null) notFound();

  // As habilidades dependem do id textual do campeão: encadeadas no índice, sem esperar o resto.
  const championsPromise = loadChampionIndex(patch);
  const abilitiesPromise = championsPromise.then((index) => {
    const champion = index.get(championId);
    return champion === undefined ? [] : loadChampionAbilities(patch, champion.ddragonId);
  });
  const [allRows, buildRows, champions, abilities, items, trees, spells] = await Promise.all([
    statsForPatch(patch),
    buildsForChampion(championId, patch),
    championsPromise,
    abilitiesPromise,
    loadItemIndex(patch),
    loadRuneTrees(patch),
    loadSpellIndex(patch),
  ]);
  const runes = runeIndexFrom(trees);

  // Posições do campeão, na ordem do jogo. A aba aberta é a pedida na URL ou a mais jogada.
  const roleOrder: readonly string[] = ROLE_ORDER;
  const ownRows = allRows
    .filter((row) => row.championId === championId)
    .toSorted((a, b) => roleOrder.indexOf(a.role) - roleOrder.indexOf(b.role));
  if (ownRows.length === 0) notFound();
  const mostPlayed = ownRows.toSorted((a, b) => b.games - a.games)[0]?.role;
  const role =
    selectedRole(
      typeof posicao === "string" ? posicao : mostPlayed,
      ownRows.map((row) => row.role),
    ) ??
    ownRows[0]?.role ??
    "";

  const roleRows = tierRows(allRows.filter((row) => row.role === role));
  const current = roleRows.find((row) => row.championId === championId);
  if (current === undefined) notFound();
  const rankedCount = roleRows.filter((row) => row.rank !== null).length;
  const totalGames = ownRows.reduce((sum, row) => sum + row.games, 0);

  const info: ChampionInfo | undefined = champions.get(championId);
  const name = info?.name ?? `Campeão ${championId}`;
  const roleLabel = ROLE_LABELS[role] ?? role;
  const sort = parseBuildSort(typeof ordem === "string" ? ordem : undefined);
  const roleOptions = buildRows.filter((option) => option.role === role);
  const { builds, smallSample } = visibleBuilds(
    championBuildsFrom(roleOptions, current.games),
    sort,
  );
  const skills = championSkillsFrom(roleOptions);
  const selected = selectedBuild(builds, typeof buildParam === "string" ? buildParam : undefined);
  const hrefFor: BuildHref = ({ sort: nextSort, build }) => {
    const query = new URLSearchParams({ posicao: role.toLowerCase() });
    if (nextSort !== DEFAULT_BUILD_SORT) query.set("ordem", nextSort);
    if (build !== undefined) query.set("build", build);
    return `/meta/${championId}?${query.toString()}`;
  };

  return (
    <main id="conteudo" className={`${mainBaseClass} gap-6`}>
      <header className="relative isolate overflow-hidden rounded-xl border border-line bg-panel">
        {info ? (
          <Image
            src={info.splash}
            alt=""
            fill
            priority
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
              <Link href={`/meta?posicao=${role.toLowerCase()}`} className={linkClass}>
                Tier list de {roleLabel}
              </Link>
            </nav>
            <h1 className="mt-2 font-display text-4xl font-bold text-parchment sm:text-5xl">
              {name}
            </h1>
            {info ? <p className="text-mist first-letter:uppercase">{info.title}</p> : null}
            <p className="mt-1 text-sm text-mist">Patch {patch}, ranqueada solo/duo no Brasil</p>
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
            href: `/meta/${championId}?posicao=${row.role.toLowerCase()}`,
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
