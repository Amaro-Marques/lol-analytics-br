const BASE_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 8_000;

/**
 * Espera antes de repetir uma chamada que falhou com 5xx ou erro de rede.
 * `attempt` começa em 0. Usa o intervalo "equal jitter": metade fixa, metade aleatória.
 */
export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
  return Math.round(ceiling / 2 + (ceiling / 2) * random());
}
