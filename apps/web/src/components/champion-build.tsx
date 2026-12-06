import Image from "next/image";
import type { ReactNode } from "react";
import type { IconInfo, ItemInfo } from "@/lib/ddragon";
import {
  type BuildChoice,
  featuredRunePage,
  formatPercent,
  type RoleBuild,
  type RunePage,
  SHARD_LABELS,
} from "@/lib/meta-view";
import { RateBar } from "./meta-ui";
import { panelClass, sectionTitleClass } from "./ui";

interface Indexes {
  readonly items: ReadonlyMap<number, ItemInfo>;
  readonly runes: ReadonlyMap<number, IconInfo>;
  readonly spells: ReadonlyMap<number, IconInfo>;
}

/**
 * Build de um campeão numa posição: runas, núcleo de itens, feitiços, botas e itens populares.
 * Tudo vem dos itens finais, runas e feitiços das partidas do patch; não há ordem de compra.
 */
export function ChampionBuild({ build, ...indexes }: { readonly build: RoleBuild } & Indexes) {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <RunesPanel build={build} runes={indexes.runes} />
      <div className="flex flex-col gap-4">
        <CorePanel core={build.core} items={indexes.items} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SpellsPanel spells={build.spells} index={indexes.spells} />
          <BootsPanel boots={build.boots} items={indexes.items} />
        </div>
      </div>
      <ItemsPanel items={build.items} index={indexes.items} />
    </div>
  );
}

/** Painel com título e um texto curto que explica de onde vem o número. */
function Panel({
  id,
  title,
  note,
  className = "",
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly note?: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className={`${panelClass} p-4 sm:p-5 ${className}`}>
      <h2 id={id} className={`${sectionTitleClass} text-lg`}>
        {title}
      </h2>
      {note ? <p className="mt-0.5 text-xs text-mist">{note}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Escolha e taxa de vitória de uma opção, com o número de jogos para dar a dimensão da amostra. */
function ChoiceMeta({ choice }: { readonly choice: BuildChoice<unknown> }) {
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="tabular-nums">
        <span className="font-semibold text-parchment">{formatPercent(choice.pickRate)}</span>{" "}
        <span className="text-mist">escolha</span>
      </span>
      <span className="flex items-center gap-1.5">
        <RateBar winRate={choice.winRate} games={choice.games} />
        <span className="sr-only">de vitórias</span>
      </span>
      <span className="text-xs text-mist tabular-nums">
        {choice.games} {choice.games === 1 ? "jogo" : "jogos"}
      </span>
    </span>
  );
}

function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="text-sm text-mist">{children}</p>;
}

function GameIcon({
  info,
  size,
  round = false,
  fallback,
}: {
  readonly info: IconInfo | undefined;
  readonly size: number;
  readonly round?: boolean;
  readonly fallback: string;
}) {
  const shape = round ? "rounded-full" : "rounded-md";
  if (info === undefined) {
    return (
      <span
        title={fallback}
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
      width={size}
      height={size}
      className={`shrink-0 border border-line bg-ink ${shape}`}
    />
  );
}

function RunesPanel({
  build,
  runes,
}: {
  readonly build: RoleBuild;
  readonly runes: ReadonlyMap<number, IconInfo>;
}) {
  const page = featuredRunePage(build);
  const featuredKeystone = page?.value.primary[0];

  return (
    <Panel
      id="runas"
      title="Runas"
      note="Página mais usada com a runa principal mais escolhida no patch."
    >
      {page === undefined ? (
        <Empty>Sem páginas de runas registradas nesta posição.</Empty>
      ) : (
        <>
          <RunePageView page={page.value} runes={runes} />
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
            <span className="text-xs text-mist">Esta página exata:</span>
            <ChoiceMeta choice={page} />
          </div>
        </>
      )}

      {build.keystones.length > 0 ? (
        <div className="mt-5">
          <h3 className="text-sm font-semibold text-parchment">Runas principais</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {build.keystones.map((choice) => (
              <li key={choice.value} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <GameIcon info={runes.get(choice.value)} size={28} round fallback="Runa" />
                <span className="min-w-36 font-medium text-parchment">
                  {runes.get(choice.value)?.name ?? `Runa ${choice.value}`}
                  {choice.value === featuredKeystone ? (
                    <span className="ml-1.5 text-xs font-normal text-gold">na página</span>
                  ) : null}
                </span>
                <ChoiceMeta choice={choice} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  );
}

function RunePageView({
  page,
  runes,
}: {
  readonly page: RunePage;
  readonly runes: ReadonlyMap<number, IconInfo>;
}) {
  const [keystone, ...primaryRest] = page.primary;
  const name = (id: number) => runes.get(id)?.name ?? `Runa ${id}`;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <div>
        <TreeTitle id={page.primaryStyle} runes={runes} />
        <ul className="mt-3 flex flex-col gap-2.5">
          {keystone !== undefined ? (
            <li className="flex items-center gap-3">
              <GameIcon info={runes.get(keystone)} size={48} round fallback="Runa principal" />
              <span className="font-semibold text-parchment">{name(keystone)}</span>
            </li>
          ) : null}
          {primaryRest.map((id) => (
            <li key={id} className="flex items-center gap-3 pl-2">
              <GameIcon info={runes.get(id)} size={32} round fallback="Runa" />
              <span className="text-sm text-parchment">{name(id)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <TreeTitle id={page.secondaryStyle} runes={runes} />
        <ul className="mt-3 flex flex-col gap-2.5">
          {page.secondary.map((id) => (
            <li key={id} className="flex items-center gap-3 pl-2">
              <GameIcon info={runes.get(id)} size={32} round fallback="Runa" />
              <span className="text-sm text-parchment">{name(id)}</span>
            </li>
          ))}
        </ul>
        <h3 className="mt-4 text-xs font-medium text-mist">Fragmentos</h3>
        <ul className="mt-1.5 flex flex-col gap-1 text-sm text-parchment">
          {page.shards.map((id, index) => (
            // Os fragmentos podem se repetir (dois de força adaptativa); a posição os separa.
            <li key={`${index}-${id}`}>{SHARD_LABELS[id] ?? `Fragmento ${id}`}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TreeTitle({
  id,
  runes,
}: {
  readonly id: number;
  readonly runes: ReadonlyMap<number, IconInfo>;
}) {
  return (
    <h3 className="flex items-center gap-2 text-sm font-semibold text-mist">
      <GameIcon info={runes.get(id)} size={20} fallback="Árvore" />
      {runes.get(id)?.name ?? `Árvore ${id}`}
    </h3>
  );
}

function CorePanel({
  core,
  items,
}: {
  readonly core: readonly BuildChoice<readonly number[]>[];
  readonly items: ReadonlyMap<number, ItemInfo>;
}) {
  const [main, ...others] = core;
  return (
    <Panel
      id="nucleo"
      title="Núcleo da build"
      note="Três itens completos que terminaram a partida juntos. Os dados não têm a ordem de compra."
    >
      {main === undefined ? (
        <Empty>Sem itens completos registrados nesta posição.</Empty>
      ) : (
        <>
          <ul className="grid grid-cols-3 gap-3">
            {main.value.map((id) => (
              <li key={id} className="flex flex-col items-center gap-2 text-center">
                <GameIcon info={items.get(id)} size={56} fallback="Item" />
                <span className="text-sm leading-tight font-medium text-parchment">
                  {items.get(id)?.name ?? `Item ${id}`}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-line pt-3">
            <ChoiceMeta choice={main} />
          </div>
          {others.length > 0 ? (
            <ul className="mt-4 flex flex-col gap-2">
              {others.map((choice) => (
                <li
                  key={choice.value.join("-")}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  <span className="flex gap-1">
                    {choice.value.map((id) => (
                      <GameIcon key={id} info={items.get(id)} size={28} fallback="Item" />
                    ))}
                  </span>
                  <span className="sr-only">
                    {choice.value.map((id) => items.get(id)?.name ?? `Item ${id}`).join(", ")}
                  </span>
                  <ChoiceMeta choice={choice} />
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </Panel>
  );
}

function SpellsPanel({
  spells,
  index,
}: {
  readonly spells: readonly BuildChoice<readonly number[]>[];
  readonly index: ReadonlyMap<number, IconInfo>;
}) {
  return (
    <Panel id="feiticos" title="Feitiços">
      {spells.length === 0 ? (
        <Empty>Sem feitiços registrados.</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {spells.map((choice) => (
            <li key={choice.value.join("-")} className="flex flex-col gap-1.5">
              <span className="flex items-center gap-2">
                {choice.value.map((id) => (
                  <GameIcon key={id} info={index.get(id)} size={32} fallback="Feitiço" />
                ))}
                <span className="text-sm font-medium text-parchment">
                  {choice.value.map((id) => index.get(id)?.name ?? `Feitiço ${id}`).join(" e ")}
                </span>
              </span>
              <ChoiceMeta choice={choice} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function BootsPanel({
  boots,
  items,
}: {
  readonly boots: readonly BuildChoice<number>[];
  readonly items: ReadonlyMap<number, ItemInfo>;
}) {
  return (
    <Panel id="botas" title="Botas">
      {boots.length === 0 ? (
        <Empty>Sem botas registradas.</Empty>
      ) : (
        <ul className="flex flex-col gap-3">
          {boots.map((choice) => (
            <li key={choice.value} className="flex flex-col gap-1.5">
              <span className="flex items-center gap-2">
                <GameIcon info={items.get(choice.value)} size={32} fallback="Bota" />
                <span className="text-sm font-medium text-parchment">
                  {items.get(choice.value)?.name ?? `Item ${choice.value}`}
                </span>
              </span>
              <ChoiceMeta choice={choice} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function ItemsPanel({
  items,
  index,
}: {
  readonly items: readonly BuildChoice<number>[];
  readonly index: ReadonlyMap<number, ItemInfo>;
}) {
  return (
    <Panel
      id="itens"
      title="Itens mais comprados"
      note="Fração das partidas em que o item completo estava no inventário final."
      className="lg:col-span-2"
    >
      {items.length === 0 ? (
        <Empty>Sem itens completos registrados.</Empty>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((choice) => {
            const info = index.get(choice.value);
            return (
              <li
                key={choice.value}
                className="flex items-start gap-3 rounded-lg border border-line bg-raised/40 p-3"
              >
                <GameIcon info={info} size={40} fallback="Item" />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="truncate text-sm font-semibold text-parchment">
                    {info?.name ?? `Item ${choice.value}`}
                  </span>
                  <ChoiceMeta choice={choice} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}
