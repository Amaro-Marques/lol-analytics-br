import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { IconInfo, ItemInfo, RuneTree } from "@/lib/ddragon";
import {
  BUILD_SORTS,
  type BuildChoice,
  type BuildSort,
  type ChampionBuild,
  formatPercent,
  metaWinRateTone,
} from "@/lib/meta-view";
import { LinkPending } from "./link-pending";
import { RateBar } from "./meta-ui";
import { RuneSheet } from "./rune-sheet";
import { TONE_TEXT } from "./status-style";
import { focusRing, panelClass, sectionTitleClass } from "./ui";

interface Indexes {
  readonly items: ReadonlyMap<number, ItemInfo>;
  readonly runes: ReadonlyMap<number, IconInfo>;
  readonly spells: ReadonlyMap<number, IconInfo>;
  readonly trees: readonly RuneTree[];
}

/** Monta o link da página com a ordem e a build escolhidas. */
export type BuildHref = (params: { readonly sort: BuildSort; readonly build?: string }) => string;

/**
 * Builds de um campeão numa posição: a lista à esquerda (mais fortes ou mais jogadas) e, ao lado,
 * a build escolhida com a página de runas aberta, feitiços, botas e outros itens. A escolha fica
 * na URL, então cada build tem link próprio e funciona sem JavaScript.
 */
export function ChampionBuilds({
  builds,
  selected,
  sort,
  hrefFor,
  ...indexes
}: {
  readonly builds: readonly ChampionBuild[];
  readonly selected: ChampionBuild;
  readonly sort: BuildSort;
  readonly hrefFor: BuildHref;
} & Indexes) {
  return (
    <section
      aria-labelledby="builds-titulo"
      className={`${panelClass} grid overflow-hidden lg:grid-cols-[19rem_minmax(0,1fr)]`}
    >
      <div className="flex min-w-0 flex-col gap-3 border-b border-line bg-ink/30 p-4 lg:border-r lg:border-b-0">
        <h2 id="builds-titulo" className={`${sectionTitleClass} text-lg`}>
          Builds
        </h2>
        <nav aria-label="Ordem das builds">
          <ul className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-ink/40 p-1">
            {BUILD_SORTS.map((option) => {
              const active = option.value === sort;
              return (
                <li key={option.value}>
                  <Link
                    href={hrefFor({ sort: option.value, build: selected.key })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold ${
                      active ? "bg-raised text-parchment" : "text-mist hover:text-parchment"
                    } ${focusRing}`}
                  >
                    {option.label}
                    <LinkPending />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        {/* No celular, uma faixa rolável: a build escolhida fica logo acima do detalhe. */}
        <ol className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 [scrollbar-width:thin] lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0 lg:pb-0">
          {builds.map((build) => (
            <BuildRow
              key={build.key}
              build={build}
              active={build.key === selected.key}
              href={hrefFor({ sort, build: build.key })}
              {...indexes}
            />
          ))}
        </ol>
        <p className="text-xs text-mist">
          Cada build é a runa principal com dois itens completos que terminaram a partida juntos.
        </p>
      </div>
      <BuildDetail build={selected} {...indexes} />
    </section>
  );
}

function BuildRow({
  build,
  active,
  href,
  items,
  runes,
}: { readonly build: ChampionBuild; readonly active: boolean; readonly href: string } & Indexes) {
  const tone = metaWinRateTone(build.winRate, build.games);
  const [first, second] = build.items;
  return (
    <li className="w-52 shrink-0 lg:w-auto">
      <Link
        href={href}
        scroll={false}
        aria-current={active ? "true" : undefined}
        className={`flex items-center gap-3 rounded-lg border px-2.5 py-2 ${
          active
            ? "border-gold/50 bg-raised shadow-[inset_3px_0_0_var(--color-gold)]"
            : "border-line lg:border-transparent hover:bg-raised/60"
        } ${focusRing}`}
      >
        <span className="flex shrink-0 gap-1">
          <GameIcon info={runes.get(build.keystone)} size={30} round />
          <GameIcon info={first === undefined ? undefined : items.get(first)} size={30} />
          <GameIcon info={second === undefined ? undefined : items.get(second)} size={30} />
        </span>
        <span className="sr-only">{buildName(build, runes, items)}: </span>
        <span className="ml-auto flex flex-col items-end leading-tight tabular-nums">
          <span className={`text-sm font-semibold ${TONE_TEXT[tone]}`}>
            {formatPercent(build.winRate)}
            <span className="sr-only"> de vitórias em</span>
          </span>
          <span className="text-xs text-mist">{gamesLabel(build.games)}</span>
        </span>
        <LinkPending />
      </Link>
    </li>
  );
}

function BuildDetail({
  build,
  items,
  runes,
  spells,
  trees,
}: { readonly build: ChampionBuild } & Indexes) {
  const page = build.runePages[0];
  const itemName = (id: number) => items.get(id)?.name ?? `Item ${id}`;
  return (
    <div className="flex min-w-0 flex-col gap-6 p-4 sm:p-6">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <span className="flex items-center gap-1.5">
          <GameIcon info={runes.get(build.keystone)} size={44} round />
          {build.items.map((id) => (
            <GameIcon key={id} info={items.get(id)} size={44} />
          ))}
        </span>
        <div className="min-w-0">
          <h3 className="font-display text-xl font-semibold text-parchment">
            {runes.get(build.keystone)?.name ?? `Runa ${build.keystone}`}
          </h3>
          <p className="text-sm text-mist">{build.items.map(itemName).join(" e ")}</p>
        </div>
        <dl className="flex gap-6 sm:ml-auto">
          <div>
            <dt className="text-xs text-mist">Vitórias</dt>
            <dd className="mt-1">
              <RateBar winRate={build.winRate} games={build.games} size="md" />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-mist">Escolha</dt>
            <dd className="mt-1 font-semibold text-parchment tabular-nums">
              {formatPercent(build.pickRate)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-mist">Jogos</dt>
            <dd className="mt-1 font-semibold text-parchment tabular-nums">{build.games}</dd>
          </div>
        </dl>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <section aria-labelledby="runas-titulo">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="runas-titulo" className="font-display text-lg font-semibold text-parchment">
              Runas
            </h3>
            {page ? (
              <p className="text-xs text-mist">
                Usada em {formatPercent(page.pickRate)} dos jogos da build,{" "}
                {formatPercent(page.winRate)} de vitórias
              </p>
            ) : null}
          </div>
          {page ? (
            <RuneSheet page={page.value} trees={trees} runes={runes} />
          ) : (
            <p className="text-sm text-mist">Sem página de runas registrada nesta build.</p>
          )}
        </section>

        <div className="grid content-start gap-5 sm:grid-cols-3 xl:grid-cols-1 xl:border-l xl:border-line xl:pl-6">
          <OptionGroup title="Feitiços" choices={build.spells}>
            {(ids) => ({
              icons: ids.map((id) => spells.get(id)),
              name: ids.map((id) => spells.get(id)?.name ?? `Feitiço ${id}`).join(" e "),
            })}
          </OptionGroup>
          <OptionGroup title="Botas" choices={build.boots}>
            {(id) => ({ icons: [items.get(id)], name: itemName(id) })}
          </OptionGroup>
          <OptionGroup title="Outros itens" choices={build.otherItems}>
            {(id) => ({ icons: [items.get(id)], name: itemName(id) })}
          </OptionGroup>
        </div>
      </div>
    </div>
  );
}

/** Lista curta de opções da build: ícones, nome, fração dos jogos da build e vitórias. */
function OptionGroup<T>({
  title,
  choices,
  children,
}: {
  readonly title: string;
  readonly choices: readonly BuildChoice<T>[];
  readonly children: (value: T) => {
    readonly icons: readonly (IconInfo | undefined)[];
    readonly name: string;
  };
}): ReactNode {
  return (
    <div>
      <h4 className="text-sm font-semibold text-parchment">{title}</h4>
      {choices.length === 0 ? (
        <p className="mt-2 text-sm text-mist">Sem registro nesta build.</p>
      ) : (
        <ul className="mt-2.5 flex flex-col gap-2.5">
          {choices.map((choice) => {
            const { icons, name } = children(choice.value);
            const tone = metaWinRateTone(choice.winRate, choice.games);
            return (
              <li key={name} className="flex items-start gap-2.5">
                <span className="flex shrink-0 gap-1">
                  {icons.map((info, index) => (
                    <GameIcon key={index} info={info} size={28} />
                  ))}
                </span>
                {/* O nome ocupa a linha toda; números na linha de baixo, para não cortar o nome. */}
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block text-sm text-pretty text-parchment">{name}</span>
                  <span className="mt-0.5 flex items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span className="text-mist">{formatPercent(choice.pickRate)} da build</span>
                    <span className={`font-semibold ${TONE_TEXT[tone]}`}>
                      {formatPercent(choice.winRate)}
                      <span className="sr-only"> de vitórias em {gamesLabel(choice.games)}</span>
                    </span>
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function GameIcon({
  info,
  size,
  round = false,
}: {
  readonly info: IconInfo | undefined;
  readonly size: number;
  readonly round?: boolean;
}) {
  const shape = round ? "rounded-full" : "rounded-md";
  if (info === undefined) {
    return (
      <span
        aria-hidden="true"
        style={{ width: size, height: size }}
        className={`block shrink-0 bg-line ${shape}`}
      />
    );
  }
  return (
    <Image
      src={info.icon}
      alt=""
      title={info.name}
      width={size}
      height={size}
      className={`shrink-0 border border-line bg-ink ${shape}`}
    />
  );
}

function gamesLabel(games: number): string {
  return `${games} ${games === 1 ? "jogo" : "jogos"}`;
}

function buildName(
  build: ChampionBuild,
  runes: ReadonlyMap<number, IconInfo>,
  items: ReadonlyMap<number, ItemInfo>,
): string {
  const keystone = runes.get(build.keystone)?.name ?? `Runa ${build.keystone}`;
  const names = build.items.map((id) => items.get(id)?.name ?? `Item ${id}`);
  return `${keystone}, ${names.join(" e ")}`;
}
