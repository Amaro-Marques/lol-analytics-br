import Image from "next/image";
import type { CSSProperties } from "react";
import { type IconInfo, type RuneInfo, type RuneTree, shardIconUrl } from "@/lib/ddragon";
import { type RunePage, SHARD_LABELS, shardRowOptions } from "@/lib/meta-view";

/** Cor de cada árvore, a mesma leitura do cliente do jogo, ajustada para o fundo escuro. */
const TREE_COLORS: Readonly<Record<number, string>> = {
  8000: "#c8aa6e", // Precisão
  8100: "#e2615f", // Dominação
  8200: "#9faafc", // Feitiçaria
  8300: "#4fb8c4", // Inspiração
  8400: "#9bd27c", // Determinação
};

const SHARD_ROW_LABELS = ["Ataque", "Flex", "Defesa"];

const shardName = (id: number) => SHARD_LABELS[id] ?? `Fragmento ${id}`;

/**
 * Página de runas aberta, como no cliente: as duas árvores inteiras, com as runas escolhidas
 * acesas na cor da árvore e as outras apagadas, e as três fileiras de fragmentos. A grade é só
 * visual; o leitor de tela recebe a lista das runas escolhidas.
 */
export function RuneSheet({
  page,
  trees,
  runes,
}: {
  readonly page: RunePage;
  readonly trees: readonly RuneTree[];
  readonly runes: ReadonlyMap<number, IconInfo>;
}) {
  const primary = trees.find((tree) => tree.id === page.primaryStyle);
  const secondary = trees.find((tree) => tree.id === page.secondaryStyle);
  const name = (id: number) => runes.get(id)?.name ?? `Runa ${id}`;

  return (
    <>
      <div aria-hidden="true" className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {primary ? <TreeView tree={primary} chosen={page.primary} firstRow={0} /> : <MissingTree />}
        <div className="flex flex-col gap-6">
          {secondary ? (
            <TreeView tree={secondary} chosen={page.secondary} firstRow={1} />
          ) : (
            <MissingTree />
          )}
          <ShardGrid shards={page.shards} />
        </div>
      </div>

      <div className="sr-only">
        <p>
          {name(page.primaryStyle)}: {page.primary.map(name).join(", ")}.
        </p>
        <p>
          {name(page.secondaryStyle)}: {page.secondary.map(name).join(", ")}.
        </p>
        <p>Fragmentos: {page.shards.map(shardName).join(", ")}.</p>
      </div>
    </>
  );
}

/** Árvore com as fileiras a partir de `firstRow`: 0 inclui as runas principais (árvore primária). */
function TreeView({
  tree,
  chosen,
  firstRow,
}: {
  readonly tree: RuneTree;
  readonly chosen: readonly number[];
  readonly firstRow: number;
}) {
  const style = { "--tree": TREE_COLORS[tree.id] ?? "var(--color-gold)" } as CSSProperties;
  const picked = new Set(chosen);

  return (
    <div style={style}>
      <p className="flex items-center gap-2 font-display text-base font-semibold text-(--tree)">
        <Image src={tree.icon} alt="" width={24} height={24} className="size-6" />
        {tree.name}
      </p>
      <div className="mt-4 flex flex-col gap-3.5">
        {tree.slots.slice(firstRow).map((slot, index) => {
          const keystones = firstRow === 0 && index === 0;
          return (
            <ul
              key={slot.map((rune) => rune.id).join("-")}
              className={`flex justify-center gap-3 ${keystones ? "border-b border-line pb-4" : ""}`}
            >
              {slot.map((rune) => (
                <RuneIcon
                  key={rune.id}
                  rune={rune}
                  chosen={picked.has(rune.id)}
                  size={keystones ? 48 : 34}
                  keystone={keystones}
                />
              ))}
            </ul>
          );
        })}
      </div>
    </div>
  );
}

function RuneIcon({
  rune,
  chosen,
  size,
  keystone,
}: {
  readonly rune: RuneInfo;
  readonly chosen: boolean;
  readonly size: number;
  readonly keystone: boolean;
}) {
  // As runas principais têm arte própria, sem moldura: a escolhida ganha brilho na cor da árvore.
  const chosenClass = keystone
    ? "drop-shadow-[0_0_10px_var(--tree)]"
    : "rounded-full bg-ink ring-2 ring-(--tree) ring-offset-2 ring-offset-panel";
  return (
    <li title={rune.name} className="grid place-items-center">
      <Image
        src={rune.icon}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
        className={chosen ? chosenClass : "rounded-full border border-line opacity-30 grayscale"}
      />
    </li>
  );
}

function ShardGrid({ shards }: { readonly shards: readonly number[] }) {
  return (
    <div>
      <p className="text-xs font-medium text-mist">Fragmentos</p>
      <div className="mt-2.5 flex flex-col gap-2">
        {SHARD_ROW_LABELS.map((label, row) => {
          const selected = shards[row];
          return (
            <div key={label} className="flex items-center gap-3">
              <span className="w-12 text-xs text-mist">{label}</span>
              <ul className="flex gap-2.5">
                {shardRowOptions(row, selected).map((id) => (
                  <ShardIcon key={id} id={id} chosen={id === selected} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShardIcon({ id, chosen }: { readonly id: number; readonly chosen: boolean }) {
  const icon = shardIconUrl(id);
  const frame = chosen ? "border-gold/70 bg-raised" : "border-line bg-ink/40 opacity-35 grayscale";
  return (
    <li
      title={shardName(id)}
      className={`grid size-8 place-items-center rounded-full border ${frame}`}
    >
      {icon ? (
        <Image src={icon} alt="" width={20} height={20} className="size-5" />
      ) : (
        <span className="text-[0.6rem] text-mist">{id}</span>
      )}
    </li>
  );
}

/** Data Dragon sem a árvore: um espaço vazio no lugar, os nomes seguem na lista do leitor de tela. */
function MissingTree() {
  return (
    <p className="rounded-lg border border-dashed border-line p-4 text-sm text-mist">
      Árvore de runas indisponível no Data Dragon.
    </p>
  );
}
