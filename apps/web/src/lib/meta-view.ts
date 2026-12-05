/**
 * Funções puras da tela de meta: ordenação, agrupamento e formatação. Não importam o banco,
 * então podem ser testadas sem conexão.
 */

/** Linha de estatística de um campeão numa posição, já convertida para número. */
export interface StatRow {
  readonly role: string;
  readonly championId: number;
  readonly games: number;
  readonly wins: number;
  /** Vitórias / jogos, entre 0 e 1. */
  readonly winRate: number;
  /** Fração dos jogos da posição em que o campeão foi escolhido, entre 0 e 1. */
  readonly pickRate: number;
  /** Limite inferior de Wilson (95%). Nulo abaixo do mínimo de amostra. */
  readonly wilsonLower: number | null;
}

/** Ordem fixa das posições na tela. */
export const ROLE_ORDER = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"] as const;

export const ROLE_LABELS: Readonly<Record<string, string>> = {
  TOP: "Topo",
  JUNGLE: "Selva",
  MIDDLE: "Meio",
  BOTTOM: "Atirador",
  UTILITY: "Suporte",
};

/**
 * Ordena para a tier list: as combinações com limite de Wilson vêm primeiro, do maior para o
 * menor. Depois vêm as de amostra abaixo do mínimo, das com mais jogos para as com menos.
 */
export function rankRows(rows: readonly StatRow[]): StatRow[] {
  return [...rows].sort((a, b) => {
    const wilsonA = a.wilsonLower;
    const wilsonB = b.wilsonLower;
    if (wilsonA !== null && wilsonB !== null) {
      return wilsonB - wilsonA || a.championId - b.championId;
    }
    if (wilsonA !== null) return -1;
    if (wilsonB !== null) return 1;
    return b.games - a.games || a.championId - b.championId;
  });
}

/** Agrupa por posição, na ordem de ROLE_ORDER, com cada grupo já ranqueado. */
export function groupByRole(rows: readonly StatRow[]): Array<{ role: string; rows: StatRow[] }> {
  return ROLE_ORDER.map((role) => ({
    role,
    rows: rankRows(rows.filter((row) => row.role === role)),
  })).filter((group) => group.rows.length > 0);
}

const percentFormat = new Intl.NumberFormat("pt-BR", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Percentual com uma casa decimal, a partir de uma fração entre 0 e 1. */
export function formatPercent(fraction: number): string {
  return percentFormat.format(fraction);
}

/** Limite de Wilson como percentual, ou traço quando a amostra é insuficiente. */
export function formatWilson(value: number | null): string {
  return value === null ? "—" : formatPercent(value);
}

/** Rótulo da amostra: suficiente quando o limite de Wilson existe. */
export function sampleLabel(row: StatRow): string {
  return row.wilsonLower === null ? "Abaixo do mínimo" : "Suficiente";
}
