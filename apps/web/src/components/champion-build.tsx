import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import type { AbilityInfo, IconInfo, ItemInfo, RuneTree } from "@/lib/ddragon";
import {
  BUILD_MIN_GAMES,
  BUILD_SORTS,
  type BuildChoice,
  type BuildSort,
  type ChampionBuild,
  type ChampionSkills,
  formatPercent,
  MAX_VISIBLE_BUILDS,
  metaWinRateTone,
} from "@/lib/meta-view";
import { type BuildArchetype, buildArchetype } from "@/lib/build-archetype";
import { LinkPending } from "./link-pending";
import { RateBar } from "./meta-ui";
import { RuneSheet } from "./rune-sheet";
import { SkillOrder } from "./skill-order";
import { TONE_TEXT } from "./status-style";
import { focusRing, panelClass, sectionTitleClass } from "./ui";

interface Indexes {
  readonly items: ReadonlyMap<number, ItemInfo>;
  readonly runes: ReadonlyMap<number, IconInfo>;
  readonly spells: ReadonlyMap<number, IconInfo>;
  readonly trees: readonly RuneTree[];
  /** Classes do campeão no Data Dragon, para o tipo da build (atirador não vira bruiser). */
  readonly championTags: readonly string[];
}

/** Tipo da build pela runa e pelos dois itens; null sem dados dos itens. */
function archetypeOf(
  build: ChampionBuild,
  items: ReadonlyMap<number, ItemInfo>,
  championTags: readonly string[],
): BuildArchetype | null {
  return buildArchetype(
    build.keystone,
    build.items.map((id) => items.get(id)?.traits),
    championTags,
  );
}

/** Ordem de habilidades da posição, que aparece junto de qualquer build. */
interface Skills {
  readonly skills: ChampionSkills | null;
  readonly abilities: readonly AbilityInfo[];
}

/** Monta o link da página com a ordem e a build escolhidas. */
export type BuildHref = (params: { readonly sort: BuildSort; readonly build?: string }) => string;

/**
 * Builds de um campeão numa posição: até três builds com amostra suficiente, lado a lado, e abaixo
 * a escolhida com a página de runas aberta, feitiços, botas e outros itens. A escolha fica na URL,
 * então cada build tem link próprio e funciona sem JavaScript.
 */
export function ChampionBuilds({
  builds,
  selected,
  smallSample,
  sort,
  hrefFor,
  skills,
  abilities,
  ...indexes
}: {
  readonly builds: readonly ChampionBuild[];
  readonly selected: ChampionBuild;
  /** Nenhuma build chegou ao mínimo de jogos: a lista traz só a mais jogada. */
  readonly smallSample: boolean;
  readonly sort: BuildSort;
  readonly hrefFor: BuildHref;
} & Indexes &
  Skills) {
  const choosable = builds.length > 1;
  return (
    <section aria-labelledby="builds-titulo" className={`${panelClass} overflow-hidden`}>
      <div className="flex flex-col gap-4 border-b border-line bg-ink/30 p-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="builds-titulo" className={`${sectionTitleClass} text-lg`}>
              Builds
            </h2>
            <p className="mt-1 text-xs text-mist">
              Runa principal com dois itens completos que terminaram a partida juntos, em até{" "}
              {MAX_VISIBLE_BUILDS} opções com {BUILD_MIN_GAMES} jogos ou mais.
            </p>
          </div>
          {choosable ? (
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
                        className={`flex min-h-11 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm sm:min-h-0 font-semibold whitespace-nowrap ${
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
          ) : null}
        </div>
        {smallSample ? (
          <p className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-mist">
            Nenhuma build chegou a {BUILD_MIN_GAMES} jogos neste patch. Abaixo está a mais jogada,
            com {gamesLabel(selected.games)}: os números ainda podem mudar bastante.
          </p>
        ) : null}
        {choosable ? (
          <ol className="grid gap-2 sm:grid-cols-3">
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
        ) : null}
      </div>
      <BuildDetail build={selected} skills={skills} abilities={abilities} {...indexes} />
    </section>
  );
}

function BuildRow({
  build,
  active,
  href,
  items,
  runes,
  championTags,
}: { readonly build: ChampionBuild; readonly active: boolean; readonly href: string } & Indexes) {
  const tone = metaWinRateTone(build.winRate, build.games);
  const archetype = archetypeOf(build, items, championTags);
  const [first, second] = build.items;
  return (
    <li>
      <Link
        href={href}
        scroll={false}
        aria-current={active ? "true" : undefined}
        className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 ${
          active
            ? "border-gold/60 bg-raised shadow-[inset_0_-3px_0_var(--color-gold)]"
            : "border-line hover:bg-raised/60"
        } ${focusRing}`}
      >
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex shrink-0 gap-1">
            <GameIcon info={runes.get(build.keystone)} size={32} round />
            <GameIcon info={first === undefined ? undefined : items.get(first)} size={32} />
            <GameIcon info={second === undefined ? undefined : items.get(second)} size={32} />
          </span>
          {archetype ? <ArchetypeTag archetype={archetype} hidden /> : null}
        </span>
        <span className="sr-only">
          {buildName(build, runes, items)}
          {archetype ? `, build ${archetype.label}` : ""}:{" "}
        </span>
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
  skills,
  abilities,
  items,
  runes,
  spells,
  trees,
  championTags,
}: { readonly build: ChampionBuild } & Indexes & Skills) {
  const page = build.runePages[0];
  const archetype = archetypeOf(build, items, championTags);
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
          {archetype ? (
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-mist">
              <ArchetypeTag archetype={archetype} />
              pelos itens: {archetype.reason}
            </p>
          ) : null}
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

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="runas-titulo" className="min-w-0">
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
          <SkillOrder skills={skills} abilities={abilities} />
        </div>

        <div className="grid content-start gap-5 sm:grid-cols-3 lg:grid-cols-1 lg:border-l lg:border-line lg:pl-6">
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

/** Etiqueta do tipo da build. `hidden` quando o texto já vai para o leitor de tela por outro lugar. */
function ArchetypeTag({
  archetype,
  hidden = false,
}: {
  readonly archetype: BuildArchetype;
  readonly hidden?: boolean;
}) {
  return (
    <span
      aria-hidden={hidden ? "true" : undefined}
      title={`Pelos itens: ${archetype.reason}`}
      className="w-fit rounded border border-gold/30 bg-gold/10 px-1.5 py-px text-xs leading-snug font-semibold text-gold-soft"
    >
      {archetype.label}
    </span>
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
