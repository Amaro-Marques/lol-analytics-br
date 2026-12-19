/**
 * Filtro e ordenação da tier list, depois de `tierRows`: o rank e o tier continuam os da posição
 * inteira. Os dois grupos (com tier e amostra pequena) nunca se misturam.
 */
import type { TieredRow } from "./meta-view";
import { normalizeChampionText } from "./meta-routes";
import { MAX_QUERY_LENGTH, type SortDir, type TierSort } from "./tier-list-params";

export { normalizeChampionText };

const nameCollator = new Intl.Collator("pt-BR", { sensitivity: "base" });

type NamedChampions = {
  get(id: number): { readonly name: string } | undefined;
};

/** Nome da coluna Campeão. Sem o Data Dragon, o id numérico entra no texto e na busca. */
export function championLabel(championId: number, champions: NamedChampions): string {
  return champions.get(championId)?.name ?? `Campeão ${championId}`;
}

/**
 * Linhas cujo nome normalizado contém a busca. Busca vazia (ou só símbolos) devolve todas, na
 * mesma ordem, sem renumerar.
 */
export function filterChampionsByQuery<T extends { readonly championId: number }>(
  rows: readonly T[],
  champions: NamedChampions,
  q: string,
): T[] {
  const needle = normalizeChampionText(q.trim().slice(0, MAX_QUERY_LENGTH));
  if (needle === "") return [...rows];
  return rows.filter((row) =>
    normalizeChampionText(championLabel(row.championId, champions)).includes(needle),
  );
}

/** Desempate: a ordem de `rankRows` (piso, ou jogos na amostra pequena) e, por fim, o id. */
function compareRankRows(a: TieredRow, b: TieredRow): number {
  const wilsonA = a.wilsonLower;
  const wilsonB = b.wilsonLower;
  if (wilsonA !== null && wilsonB !== null) {
    return wilsonB - wilsonA || a.championId - b.championId;
  }
  if (wilsonA !== null) return -1;
  if (wilsonB !== null) return 1;
  return b.games - a.games || a.championId - b.championId;
}

function columnValue(row: TieredRow, sort: TierSort): number | null {
  if (sort === "vitorias") return row.winRate;
  if (sort === "escolha") return row.pickRate;
  if (sort === "jogos") return row.games;
  return row.wilsonLower;
}

function compareColumn(
  a: TieredRow,
  b: TieredRow,
  sort: TierSort,
  dir: SortDir,
  nameOf: (row: TieredRow) => string,
): number {
  if (sort === "campeao") {
    const delta = nameCollator.compare(nameOf(a), nameOf(b));
    return dir === "asc" ? delta : -delta;
  }
  const valueA = columnValue(a, sort);
  const valueB = columnValue(b, sort);
  if (valueA === null || valueB === null) {
    if (valueA === null && valueB === null) return 0;
    return valueA === null ? 1 : -1;
  }
  return dir === "asc" ? valueA - valueB : valueB - valueA;
}

/**
 * Ordena cada grupo pela coluna. A amostra pequena fica depois: um campeão com três jogos e 100%
 * de vitórias não sobe ao topo. No piso, o piso nulo desse grupo deixa o desempate por jogos.
 */
export function sortTierRows(
  rows: readonly TieredRow[],
  sort: TierSort,
  dir: SortDir,
  nameOf: (row: TieredRow) => string,
): TieredRow[] {
  const ranked: TieredRow[] = [];
  const small: TieredRow[] = [];
  for (const row of rows) {
    if (row.tier === null) small.push(row);
    else ranked.push(row);
  }
  const compare = (a: TieredRow, b: TieredRow) =>
    compareColumn(a, b, sort, dir, nameOf) || compareRankRows(a, b);
  return [...ranked.toSorted(compare), ...small.toSorted(compare)];
}
