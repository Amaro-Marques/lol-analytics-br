/** Rótulos em português usados no perfil e na partida ao vivo. */

export const TIER_LABELS: Readonly<Record<string, string>> = {
  IRON: "Ferro",
  BRONZE: "Bronze",
  SILVER: "Prata",
  GOLD: "Ouro",
  PLATINUM: "Platina",
  EMERALD: "Esmeralda",
  DIAMOND: "Diamante",
  MASTER: "Mestre",
  GRANDMASTER: "Grão-Mestre",
  CHALLENGER: "Desafiante",
};

export const POSITION_LABELS: Readonly<Record<string, string>> = {
  TOP: "Topo",
  JUNGLE: "Selva",
  MIDDLE: "Meio",
  BOTTOM: "Atirador",
  UTILITY: "Suporte",
};

export interface EloParts {
  readonly tier: string;
  /** Null nos elos apex, que não têm divisão. */
  readonly division: string | null;
}

/** "Diamante II", ou só "Mestre" nos elos apex. */
export function eloLabel(ranked: EloParts): string {
  const tier = TIER_LABELS[ranked.tier] ?? ranked.tier;
  return ranked.division ? `${tier} ${ranked.division}` : tier;
}

const decimalFormat = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Número com uma casa e vírgula decimal, como o português do Brasil escreve: "6,2". */
export function formatDecimal(value: number): string {
  return decimalFormat.format(value);
}

const compactFormat = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

/** Pontos de maestria abreviados: "245 mil", "1,2 mi". */
export function formatCompact(value: number): string {
  return compactFormat.format(value);
}
