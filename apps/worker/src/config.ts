/**
 * Parâmetros da ingestão. Ficam no código, com valores do roteiro, para não ampliar as variáveis
 * de ambiente nesta fase. Ajustar aqui e documentar em docs/DECISIONS.md.
 */
import { MIN_SAMPLE_GAMES } from "@lol/shared/stats";

export interface IngestConfig {
  /** Quantas páginas de ladder buscar por divisão (cada página tem até 205 jogadores). */
  readonly seedPagesPerDivision: number;
  /** Profundidade máxima da descoberta: jogadores acima dela não são expandidos. */
  readonly maxDepth: number;
  /** Ids de partida pedidos por jogador, no máximo 100 pela API. */
  readonly matchesPerPlayer: number;
  /** Janela de tempo para as partidas, em dias. */
  readonly matchWindowDays: number;
  /** Intervalo mínimo entre duas coletas de ids do mesmo jogador. */
  readonly refreshAfterMs: number;
  /** Intervalo entre duas sementes (LEAGUE-V4) da mesma região. */
  readonly seedIntervalMs: number;
  /** Intervalo entre duas agregações da mesma região. */
  readonly aggregateIntervalMs: number;
  /** Jogos mínimos de um campeão numa posição para ter limite de Wilson (ver DECISIONS, 018). */
  readonly minSampleGames: number;
  /** Jobs em paralelo por processo. O rate limit do cliente Riot continua valendo por cima. */
  readonly concurrency: number;
}

const HOUR_MS = 60 * 60 * 1000;

export const DEFAULT_INGEST_CONFIG: IngestConfig = {
  seedPagesPerDivision: 5,
  maxDepth: 1,
  matchesPerPlayer: 20,
  matchWindowDays: 14,
  refreshAfterMs: 6 * HOUR_MS,
  seedIntervalMs: 6 * HOUR_MS,
  aggregateIntervalMs: HOUR_MS,
  minSampleGames: MIN_SAMPLE_GAMES,
  concurrency: 8,
};
