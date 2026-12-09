/**
 * Endereços das páginas do meta: o campeão pelo nome (/meta/nami) e a rota em forma curta
 * (/meta/nami/sup). Os ids numéricos e o parâmetro antigo `posicao` continuam aceitos e são
 * redirecionados para a forma canônica.
 */
import type { ChampionInfo } from "./ddragon";

/** Rota curta de cada posição da Riot, como a comunidade escreve. */
export const LANE_SLUGS: Readonly<Record<string, string>> = {
  TOP: "top",
  JUNGLE: "jg",
  MIDDLE: "mid",
  BOTTOM: "bot",
  UTILITY: "sup",
};

/** Outras grafias aceitas na URL: o nome da Riot, por extenso e em português. */
const LANE_ALIASES: Readonly<Record<string, string>> = {
  top: "TOP",
  toplane: "TOP",
  topo: "TOP",
  jg: "JUNGLE",
  jungle: "JUNGLE",
  jungler: "JUNGLE",
  selva: "JUNGLE",
  mid: "MIDDLE",
  middle: "MIDDLE",
  midlane: "MIDDLE",
  meio: "MIDDLE",
  bot: "BOTTOM",
  bottom: "BOTTOM",
  adc: "BOTTOM",
  atirador: "BOTTOM",
  sup: "UTILITY",
  support: "UTILITY",
  utility: "UTILITY",
  suporte: "UTILITY",
};

/** Posição da Riot (TOP, UTILITY...) a partir da rota na URL, ou undefined se não reconhecer. */
export function roleFromLane(lane: string | undefined): string | undefined {
  return lane === undefined ? undefined : LANE_ALIASES[lane.toLowerCase()];
}

/** Rota curta da posição na URL (UTILITY vira sup). */
export function laneSlug(role: string): string {
  return LANE_SLUGS[role] ?? role.toLowerCase();
}

/** Ids do Data Dragon que não servem de endereço: o Wukong é MonkeyKing no Data Dragon. */
const SLUG_OVERRIDES: Readonly<Record<string, string>> = { MonkeyKing: "wukong" };

/**
 * Só letras e números, sem acento e em minúsculas: "Kai'Sa" vira "kaisa". "&" vira "e", para
 * "Nunu & Willump" bater com "Nunu e Willump". A busca da tier list usa a mesma regra.
 */
export function normalizeChampionText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/&/g, "e")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase();
}

/** Endereço canônico do campeão: o id do Data Dragon em minúsculas ("kaisa", "missfortune"). */
export function championSlug(info: Pick<ChampionInfo, "ddragonId">): string {
  return SLUG_OVERRIDES[info.ddragonId] ?? info.ddragonId.toLowerCase();
}

export interface ResolvedChampion {
  readonly id: number;
  /** Como o campeão deve aparecer na URL. Sem o Data Dragon, o próprio id. */
  readonly slug: string;
}

/**
 * Acha o campeão pelo que veio na URL: o endereço canônico, o nome em português ("bardo",
 * "nunuewillump"), o id do Data Dragon ("monkeyking") ou o id numérico da Riot. Sem o índice do
 * Data Dragon, só o id numérico funciona.
 */
export function resolveChampion(
  param: string,
  champions: ReadonlyMap<number, ChampionInfo>,
): ResolvedChampion | null {
  if (/^\d{1,6}$/.test(param)) {
    const id = Number(param);
    const info = champions.get(id);
    if (info !== undefined) return { id, slug: championSlug(info) };
    return champions.size === 0 ? { id, slug: param } : null;
  }

  const wanted = normalizeChampionText(decodeURIComponent(param));
  if (wanted === "") return null;
  for (const [id, info] of champions) {
    if (
      championSlug(info) === wanted ||
      normalizeChampionText(info.ddragonId) === wanted ||
      normalizeChampionText(info.name) === wanted
    ) {
      return { id, slug: championSlug(info) };
    }
  }
  return null;
}

/**
 * Link da página de campeão. Sem o Data Dragon (`info` ausente), usa o id numérico, que a página
 * também aceita. `query` leva a build e a ordem escolhidas.
 */
export function championHref(
  championId: number,
  info: Pick<ChampionInfo, "ddragonId"> | undefined,
  role?: string,
  query?: URLSearchParams,
): string {
  const path = `/meta/${info === undefined ? championId : championSlug(info)}`;
  const lane = role === undefined ? "" : `/${laneSlug(role)}`;
  const search = query === undefined || query.size === 0 ? "" : `?${query.toString()}`;
  return `${path}${lane}${search}`;
}

/**
 * Link da tier list numa posição. `query` leva a busca e a ordenação; `lane` da query é trocado
 * pela rota desta posição, para a troca de aba não voltar para a rota anterior.
 */
export function tierListHref(role: string, query?: URLSearchParams): string {
  const params = new URLSearchParams();
  params.set("lane", laneSlug(role));
  if (query !== undefined) {
    for (const [key, value] of query) {
      if (key === "lane") continue;
      params.append(key, value);
    }
  }
  return `/meta?${params.toString()}`;
}
