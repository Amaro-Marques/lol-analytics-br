import type { ChampionRoleStatInsert, RoleCount } from "@lol/db/aggregation";
import { pickRate, toFourDecimals, wilsonLowerBound, winRate } from "@lol/shared/stats";

export interface BuildInput {
  readonly region: string;
  readonly patch: string;
  readonly counts: readonly RoleCount[];
  /** Jogos mínimos para calcular o limite de Wilson. Abaixo disso, a linha fica sem ele. */
  readonly minSampleGames: number;
}

/**
 * Transforma as contagens por (posição, campeão) em linhas da tabela: taxa de vitória, taxa de
 * escolha na posição e limite de Wilson. O limite fica nulo abaixo da amostra mínima.
 */
export function buildChampionRoleStats(input: BuildInput): ChampionRoleStatInsert[] {
  const { region, patch, counts, minSampleGames } = input;

  // Total de jogos por posição: o denominador da taxa de escolha.
  const totalByRole = new Map<string, number>();
  for (const row of counts) {
    totalByRole.set(row.role, (totalByRole.get(row.role) ?? 0) + row.games);
  }

  return counts.map((row) => {
    const total = totalByRole.get(row.role) ?? row.games;
    const wilson = row.games >= minSampleGames ? wilsonLowerBound(row.wins, row.games) : null;

    return {
      region,
      patch,
      role: row.role,
      championId: row.championId,
      games: row.games,
      wins: row.wins,
      winRate: format(winRate(row.wins, row.games)),
      pickRate: format(pickRate(row.games, total)),
      wilsonLower: wilson === null ? null : format(wilson),
    };
  });
}

/** Texto com 4 casas, o formato aceito pela coluna `numeric(5,4)`. */
function format(value: number): string {
  return toFourDecimals(value).toFixed(4);
}
