/**
 * Estado da tier list na URL: busca (`q`) e ordenação (`sort`, `dir`). A forma canônica omite os
 * padrões, para `/meta?lane=mid` continuar sendo a lista inteira ordenada pelo piso.
 */
import { TIER_FLOOR_TOOLTIP } from "./meta-view";
import { normalizeChampionText, roleFromLane, tierListHref } from "./meta-routes";

export const TIER_SORTS = ["piso", "campeao", "vitorias", "escolha", "jogos"] as const;

export type TierSort = (typeof TIER_SORTS)[number];

export type SortDir = "asc" | "desc";

/** Direção ao escolher a coluna: nome de A a Z, números do maior para o menor. */
export const DEFAULT_DIR: Readonly<Record<TierSort, SortDir>> = {
  piso: "desc",
  campeao: "asc",
  vitorias: "desc",
  escolha: "desc",
  jogos: "desc",
};

export const MAX_QUERY_LENGTH = 40;

export const EMPTY_SEARCH_TITLE = "Nenhum campeão encontrado";

export interface TierListState {
  /** Já com trim, no máximo 40 caracteres, e vazio quando a normalização não deixa letra ou número. */
  readonly q: string;
  readonly sort: TierSort;
  readonly dir: SortDir;
}

const SORT_COLUMN_LABEL: Readonly<Record<TierSort, string>> = {
  piso: "Piso",
  campeao: "nome",
  vitorias: "Vitórias",
  escolha: "Escolha",
  jogos: "Jogos",
};

/** Opções do controle "Ordenar por". O valor é a chave da URL. */
export const TIER_SORT_OPTIONS: readonly { readonly value: TierSort; readonly label: string }[] = [
  { value: "piso", label: "Piso" },
  { value: "campeao", label: "Nome do campeão" },
  { value: "vitorias", label: "Vitórias" },
  { value: "escolha", label: "Escolha" },
  { value: "jogos", label: "Jogos" },
];

/** Primeiro valor string. Parâmetro repetido vem como array; valor ausente fica undefined. */
export function firstSearchParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.find((item) => typeof item === "string");
  return undefined;
}

function isTierSort(value: string | undefined): value is TierSort {
  return value !== undefined && (TIER_SORTS as readonly string[]).includes(value);
}

/** Recorta e descarta busca que, sem acento nem símbolo, não tem o que comparar. */
export function sanitizeTierQuery(raw: string): string {
  const trimmed = raw.trim().slice(0, MAX_QUERY_LENGTH);
  return normalizeChampionText(trimmed) === "" ? "" : trimmed;
}

/** Lê `q`, `sort` e `dir`. Valor inválido cai no padrão, sem erro. `dir` sem `sort` válido é ignorado. */
export function parseTierListParams(params: {
  readonly q?: string | string[];
  readonly sort?: string | string[];
  readonly dir?: string | string[];
  /**
   * Coluna que a página mostrou no formulário do celular. Se `sort` mudou, `dir` é ignorado e a
   * coluna nova entra na direção padrão: o select de direção ainda carrega a direção antiga,
   * porque sem JavaScript ele não acompanha a troca.
   */
  readonly sortAtual?: string | string[];
}): TierListState {
  const sortRaw = firstSearchParam(params.sort);
  const sort = isTierSort(sortRaw) ? sortRaw : "piso";
  const previous = firstSearchParam(params.sortAtual);
  const columnChanged = isTierSort(sortRaw) && isTierSort(previous) && previous !== sortRaw;
  const dirRaw = firstSearchParam(params.dir);
  const dir =
    !columnChanged && isTierSort(sortRaw) && (dirRaw === "asc" || dirRaw === "desc")
      ? dirRaw
      : DEFAULT_DIR[sort];
  return { q: sanitizeTierQuery(firstSearchParam(params.q) ?? ""), sort, dir };
}

/**
 * Query canônica: `lane`, `q`, `sort`, `dir`, sem os padrões. A direção some quando é a padrão da
 * coluna (`desc` nas numéricas, `asc` no nome), e `sort` some junto quando a ordem é a do piso.
 */
export function tierListQuery(input: {
  readonly lane?: string;
  readonly q?: string;
  readonly sort?: TierSort;
  readonly dir?: SortDir;
}): URLSearchParams {
  const params = new URLSearchParams();
  if (input.lane !== undefined && input.lane !== "") params.set("lane", input.lane);
  const q = sanitizeTierQuery(input.q ?? "");
  if (q !== "") params.set("q", q);
  const sort = input.sort ?? "piso";
  const dir = input.dir ?? DEFAULT_DIR[sort];
  if (!(sort === "piso" && dir === "desc")) params.set("sort", sort);
  if (dir !== DEFAULT_DIR[sort]) params.set("dir", dir);
  return params;
}

/** Próximo estado ao clicar num cabeçalho: coluna nova usa a direção padrão; a ativa inverte. */
export function nextSortState(
  current: Pick<TierListState, "sort" | "dir">,
  column: TierSort,
): Pick<TierListState, "sort" | "dir"> {
  if (current.sort !== column) return { sort: column, dir: DEFAULT_DIR[column] };
  return { sort: column, dir: current.dir === "asc" ? "desc" : "asc" };
}

/**
 * Destino do `?posicao=` antigo, preservando busca e ordenação. Sem posição reconhecida, não há
 * redirecionamento. Array é ignorado, como a página já fazia.
 */
export function tierListHrefFromPosicao(
  posicao: string | string[] | undefined,
  state: TierListState,
): string | undefined {
  const role = roleFromLane(typeof posicao === "string" ? posicao : undefined);
  if (role === undefined) return undefined;
  return tierListHref(role, tierListQuery(state));
}

/** Rótulos do select de direção. No nome, A → Z; nas outras colunas, maior primeiro. */
export function sortDirectionOptions(
  sort: TierSort,
): readonly { readonly value: SortDir; readonly label: string }[] {
  if (sort === "campeao") {
    return [
      { value: "asc", label: "A → Z" },
      { value: "desc", label: "Z → A" },
    ];
  }
  return [
    { value: "desc", label: "Maior primeiro" },
    { value: "asc", label: "Menor primeiro" },
  ];
}

function directionPhrase(sort: TierSort, dir: SortDir): string {
  if (sort === "campeao") return dir === "asc" ? "de A a Z" : "de Z a A";
  return dir === "desc" ? "do maior para o menor" : "do menor para o maior";
}

/** Frase de status quando a ordem não é a padrão. No padrão, null: a página não repete o óbvio. */
export function sortStatusText(sort: TierSort, dir: SortDir): string | null {
  if (sort === "piso" && dir === "desc") return null;
  return `Ordenado por ${SORT_COLUMN_LABEL[sort]}, ${directionPhrase(sort, dir)}`;
}

/** Contagem da busca, no singular ou no plural. */
export function searchResultText(count: number, q: string, roleLabel: string): string {
  const noun = count === 1 ? "campeão encontrado" : "campeões encontrados";
  return `${count} ${noun} para “${q}” no ${roleLabel}`;
}

/** Detalhe do estado vazio. O título fica em EMPTY_SEARCH_TITLE. */
export function emptySearchDetail(roleLabel: string, q: string): string {
  return `Nenhum campeão do ${roleLabel} corresponde a “${q}” neste patch.`;
}

/** Legenda da tabela, para leitor de tela. A busca entra no fim, quando existe. */
export function tierListCaption(
  roleLabel: string,
  sort: TierSort,
  dir: SortDir,
  q: string,
): string {
  const base =
    sort === "piso" && dir === "desc"
      ? `Tier list de ${roleLabel}, ordenada pelo piso (${TIER_FLOOR_TOOLTIP})`
      : `Tier list de ${roleLabel}, ordenada por ${SORT_COLUMN_LABEL[sort]}, ${directionPhrase(sort, dir)}`;
  return q === "" ? base : `${base}, filtrada por “${q}”`;
}

/** Valor de aria-sort. Cabeçalhos que não ordenam (# e Tier) não usam este atributo. */
export function ariaSortValue(
  column: TierSort,
  sort: TierSort,
  dir: SortDir,
): "ascending" | "descending" | "none" {
  if (column !== sort) return "none";
  return dir === "asc" ? "ascending" : "descending";
}

/**
 * Continuação do nome da coluna, só para leitor de tela. Na coluna inativa, descreve a direção
 * que o clique vai aplicar; na ativa, o estado atual e que outro clique inverte.
 */
export function sortControlDescription(column: TierSort, sort: TierSort, dir: SortDir): string {
  if (column === "campeao") {
    if (column !== sort) return ", ordenar de A a Z";
    return dir === "asc"
      ? ", ordenado de A a Z. Ativar para inverter"
      : ", ordenado de Z a A. Ativar para inverter";
  }
  if (column !== sort) return ", ordenar do maior para o menor";
  return dir === "asc"
    ? ", ordenado do menor para o maior. Ativar para inverter"
    : ", ordenado do maior para o menor. Ativar para inverter";
}
