/**
 * Nomes e ícones de campeões, feitiços, runas e itens pelo Data Dragon, o CDN público da Riot
 * (sem chave). Os dados vêm de uma versão do patch e são cacheados pelo Next por um dia.
 * Uso conforme a documentação do Data Dragon; o site exibe o aviso de não endosso no rodapé.
 */
import { DDRAGON_URL as DDRAGON, versionForPatch } from "@lol/riot/ddragon";

const REVALIDATE_SECONDS = 24 * 60 * 60;
const LOCALE = "pt_BR";

export interface ChampionInfo {
  readonly name: string;
  readonly title: string;
  /** URL do ícone quadrado do campeão. */
  readonly icon: string;
  /** URL da arte de abertura (splash) da skin padrão. */
  readonly splash: string;
  /** Classes do Data Dragon (Fighter, Mage, Assassin, Marksman, Support, Tank). */
  readonly tags: readonly string[];
  /** Notas de 0 a 10 do Data Dragon para dano físico e mágico. Servem de estimativa de dano. */
  readonly attack: number;
  readonly magic: number;
}

/** Feitiço de invocador ou runa: nome e ícone. */
export interface IconInfo {
  readonly name: string;
  readonly icon: string;
}

interface ChampionJson {
  readonly data: Record<
    string,
    {
      readonly id: string;
      readonly key: string;
      readonly name: string;
      readonly title: string;
      readonly image: { readonly full: string };
      readonly tags?: readonly string[];
      readonly info?: { readonly attack?: number; readonly magic?: number };
    }
  >;
}

interface SummonerJson {
  readonly data: Record<
    string,
    { readonly key: string; readonly name: string; readonly image: { readonly full: string } }
  >;
}

interface RuneJson {
  readonly id: number;
  readonly name: string;
  readonly icon: string;
}

interface RuneStyleJson extends RuneJson {
  readonly slots: readonly { readonly runes: readonly RuneJson[] }[];
}

interface ItemJson {
  readonly data: Record<
    string,
    {
      readonly name: string;
      readonly plaintext?: string;
      readonly image: { readonly full: string };
    }
  >;
}

/** Item: nome, descrição curta e ícone. */
export interface ItemInfo extends IconInfo {
  readonly description: string;
}

async function versionFor(patch: string): Promise<string | undefined> {
  const versions = await fetchJson<string[]>(`${DDRAGON}/api/versions.json`);
  return versionForPatch(versions, patch);
}

/**
 * Índice de campeões por id numérico (o `key` do champion.json, o mesmo id da API da Riot).
 * Se o Data Dragon estiver fora, devolve um mapa vazio e a página mostra o id no lugar do nome.
 */
export async function loadChampionIndex(patch: string): Promise<Map<number, ChampionInfo>> {
  try {
    const version = await versionFor(patch);
    if (version === undefined) return new Map();

    const champions = await fetchJson<ChampionJson>(
      `${DDRAGON}/cdn/${version}/data/${LOCALE}/champion.json`,
    );
    const index = new Map<number, ChampionInfo>();
    for (const champion of Object.values(champions.data)) {
      index.set(Number(champion.key), {
        name: champion.name,
        title: champion.title,
        icon: `${DDRAGON}/cdn/${version}/img/champion/${champion.image.full}`,
        splash: `${DDRAGON}/cdn/img/champion/splash/${champion.id}_0.jpg`,
        tags: champion.tags ?? [],
        attack: champion.info?.attack ?? 0,
        magic: champion.info?.magic ?? 0,
      });
    }
    return index;
  } catch (error) {
    console.warn("Data Dragon indisponível; mostrando ids no lugar dos nomes.", error);
    return new Map();
  }
}

/**
 * Índice da versão mais recente do Data Dragon, para telas sem um patch de referência. Passar um
 * patch vazio cai no fallback de `versionForPatch`, que usa a primeira versão da lista.
 */
export function loadLatestChampionIndex(): Promise<Map<number, ChampionInfo>> {
  return loadChampionIndex("");
}

/** Ícone de perfil na versão mais recente. Null se o Data Dragon estiver fora. */
export async function profileIconUrl(iconId: number): Promise<string | null> {
  try {
    const version = await versionFor("");
    return version === undefined ? null : `${DDRAGON}/cdn/${version}/img/profileicon/${iconId}.png`;
  } catch (error) {
    console.warn("Data Dragon indisponível; perfil sem ícone.", error);
    return null;
  }
}

/** Feitiços de invocador da versão mais recente, por id numérico (4 é Flash, 11 é Golpear). */
export function loadLatestSpellIndex(): Promise<Map<number, IconInfo>> {
  return loadSpellIndex("");
}

/** Feitiços de invocador da versão do patch. Patch vazio usa a versão mais recente. */
export async function loadSpellIndex(patch: string): Promise<Map<number, IconInfo>> {
  try {
    const version = await versionFor(patch);
    if (version === undefined) return new Map();

    const spells = await fetchJson<SummonerJson>(
      `${DDRAGON}/cdn/${version}/data/${LOCALE}/summoner.json`,
    );
    const index = new Map<number, IconInfo>();
    for (const spell of Object.values(spells.data)) {
      index.set(Number(spell.key), {
        name: spell.name,
        icon: `${DDRAGON}/cdn/${version}/img/spell/${spell.image.full}`,
      });
    }
    return index;
  } catch (error) {
    console.warn("Data Dragon indisponível; feitiços sem ícone.", error);
    return new Map();
  }
}

/** Runas e árvores de runas da versão mais recente, por id (8010 é Conquistador, 8000 é Precisão). */
export function loadLatestRuneIndex(): Promise<Map<number, IconInfo>> {
  return loadRuneIndex("");
}

/** Runas e árvores de runas da versão do patch. Patch vazio usa a versão mais recente. */
export async function loadRuneIndex(patch: string): Promise<Map<number, IconInfo>> {
  return runeIndexFrom(await loadRuneTrees(patch));
}

export interface RuneInfo extends IconInfo {
  readonly id: number;
}

/** Árvore de runas: a fileira 0 tem as runas principais; as fileiras 1 a 3, as demais. */
export interface RuneTree extends RuneInfo {
  readonly slots: readonly (readonly RuneInfo[])[];
}

/** Árvores de runas completas da versão do patch, na ordem do Data Dragon. */
export async function loadRuneTrees(patch: string): Promise<RuneTree[]> {
  try {
    const version = await versionFor(patch);
    if (version === undefined) return [];

    const styles = await fetchJson<RuneStyleJson[]>(
      `${DDRAGON}/cdn/${version}/data/${LOCALE}/runesReforged.json`,
    );
    const rune = (item: RuneJson): RuneInfo => ({
      id: item.id,
      name: item.name,
      icon: `${DDRAGON}/cdn/img/${item.icon}`,
    });
    return styles.map((style) => ({
      ...rune(style),
      slots: style.slots.map((slot) => slot.runes.map(rune)),
    }));
  } catch (error) {
    console.warn("Data Dragon indisponível; runas sem ícone.", error);
    return [];
  }
}

/** Árvores e runas por id (8010 é Conquistador, 8000 é Precisão). */
export function runeIndexFrom(trees: readonly RuneTree[]): Map<number, IconInfo> {
  const index = new Map<number, IconInfo>();
  for (const tree of trees) {
    index.set(tree.id, { name: tree.name, icon: tree.icon });
    for (const rune of tree.slots.flat()) {
      index.set(rune.id, { name: rune.name, icon: rune.icon });
    }
  }
  return index;
}

/** Ícones dos fragmentos de runa, que não estão no runesReforged.json. */
const SHARD_ICON_FILES: Readonly<Record<number, string>> = {
  5001: "StatModsHealthScalingIcon.png",
  5005: "StatModsAttackSpeedIcon.png",
  5007: "StatModsCDRScalingIcon.png",
  5008: "StatModsAdaptiveForceIcon.png",
  5010: "StatModsMovementSpeedIcon.png",
  5011: "StatModsHealthPlusIcon.png",
  5013: "StatModsTenacityIcon.png",
};

/** URL do ícone de um fragmento, ou undefined para um id desconhecido. */
export function shardIconUrl(id: number): string | undefined {
  const file = SHARD_ICON_FILES[id];
  return file === undefined ? undefined : `${DDRAGON}/cdn/img/perk-images/StatMods/${file}`;
}

/** Itens da versão do patch, por id numérico (3078 é Força da Trindade). */
export async function loadItemIndex(patch: string): Promise<Map<number, ItemInfo>> {
  try {
    const version = await versionFor(patch);
    if (version === undefined) return new Map();

    const items = await fetchJson<ItemJson>(`${DDRAGON}/cdn/${version}/data/${LOCALE}/item.json`);
    const index = new Map<number, ItemInfo>();
    for (const [id, item] of Object.entries(items.data)) {
      index.set(Number(id), {
        name: item.name,
        description: item.plaintext ?? "",
        icon: `${DDRAGON}/cdn/${version}/img/item/${item.image.full}`,
      });
    }
    return index;
  } catch (error) {
    console.warn("Data Dragon indisponível; itens sem ícone.", error);
    return new Map();
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { next: { revalidate: REVALIDATE_SECONDS } });
  if (!response.ok) {
    throw new Error(`Data Dragon respondeu ${response.status} em ${url}`);
  }
  return (await response.json()) as T;
}
