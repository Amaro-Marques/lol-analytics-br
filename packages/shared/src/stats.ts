/**
 * Fórmulas de estatística usadas nas tabelas agregadas. Ficam em `shared` para o worker gravar e
 * o site poder reusar a mesma regra.
 */

/** z para 95% de confiança, o padrão do intervalo de Wilson. */
export const Z_95 = 1.96;

/**
 * Jogos mínimos de um campeão numa posição para ter limite de Wilson (DECISIONS, 018). O worker
 * grava com ele e o site o mostra na tier list.
 */
export const MIN_SAMPLE_GAMES = 100;

/**
 * Limite inferior do intervalo de confiança de Wilson para uma proporção. Com poucas partidas a
 * taxa bruta engana: 2 vitórias em 2 jogos dão 100%, mas o limite inferior fica bem mais baixo,
 * e ordenar por ele não premia amostras pequenas. Devolve 0 sem amostra.
 */
export function wilsonLowerBound(wins: number, games: number, z: number = Z_95): number {
  assertCounts(wins, games);
  if (games === 0) return 0;

  const p = wins / games;
  const z2 = z * z;
  const center = p + z2 / (2 * games);
  const margin = z * Math.sqrt((p * (1 - p)) / games + z2 / (4 * games * games));
  return (center - margin) / (1 + z2 / games);
}

/** Taxa de vitória (vitórias / jogos). Devolve 0 sem jogos. */
export function winRate(wins: number, games: number): number {
  assertCounts(wins, games);
  return games === 0 ? 0 : wins / games;
}

/**
 * Taxa de escolha: a fração dos jogos de uma posição em que o campeão foi escolhido. `total` é o
 * número de jogos da mesma posição no patch e na região.
 */
export function pickRate(games: number, total: number): number {
  if (games < 0 || total < 0 || games > total) {
    throw new RangeError(`pickRate: games (${games}) fora de 0..${total}`);
  }
  return total === 0 ? 0 : games / total;
}

/** Arredonda para 4 casas, a precisão das colunas `numeric(5,4)`. */
export function toFourDecimals(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function assertCounts(wins: number, games: number): void {
  if (!Number.isInteger(wins) || !Number.isInteger(games) || wins < 0 || games < 0) {
    throw new RangeError(`contagens inválidas: wins=${wins}, games=${games}`);
  }
  if (wins > games) {
    throw new RangeError(`wins (${wins}) maior que games (${games})`);
  }
}
