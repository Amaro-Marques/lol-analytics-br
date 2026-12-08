/**
 * Janelas de rate limit da Riot e contagem de chamadas por bucket.
 *
 * A Riot informa os limites como `"20:1,100:120"` (quantidade:segundos, separados por vírgula).
 * Um bucket guarda o instante de cada chamada feita e calcula quando a próxima cabe em todas
 * as janelas ao mesmo tempo.
 */

export interface RateWindow {
  readonly limit: number;
  readonly seconds: number;
}

/** Limites de uma chave de desenvolvimento. Valem até a primeira resposta informar os reais. */
export const DEFAULT_WINDOWS: readonly RateWindow[] = [
  { limit: 20, seconds: 1 },
  { limit: 100, seconds: 120 },
];

/** Lê `X-App-Rate-Limit` ou `X-Method-Rate-Limit`. Retorna null se ausente ou inválido. */
export function parseRateLimitHeader(value: string | null): RateWindow[] | null {
  if (value === null) return null;

  const windows: RateWindow[] = [];
  for (const part of value.split(",")) {
    const [limitText, secondsText, extra] = part.trim().split(":");
    const limit = Number(limitText);
    const seconds = Number(secondsText);
    const valid =
      extra === undefined && Number.isInteger(limit) && Number.isInteger(seconds) && limit > 0;
    if (!valid || seconds <= 0) return null;
    windows.push({ limit, seconds });
  }
  return windows.length > 0 ? windows : null;
}

export class RateBucket {
  private windows: readonly RateWindow[];
  private readonly hits: number[] = [];
  private blockedUntil = 0;

  constructor(windows: readonly RateWindow[]) {
    this.windows = windows;
  }

  setWindows(windows: readonly RateWindow[]): void {
    this.windows = windows;
  }

  /** Bloqueia o bucket até `until` (epoch em ms), como faz um 429 com Retry-After. */
  block(until: number): void {
    this.blockedUntil = Math.max(this.blockedUntil, until);
  }

  /** Menor instante, a partir de `now`, em que uma chamada cabe em todas as janelas. */
  nextAvailableAt(now: number): number {
    let at = Math.max(now, this.blockedUntil);
    // Avançar o instante só remove chamadas das janelas, então repetir até estabilizar.
    for (;;) {
      let next = at;
      for (const { limit, seconds } of this.windows) {
        const span = seconds * 1000;
        const recent = this.hits.filter((time) => time > at - span);
        if (recent.length >= limit) {
          const blocking = recent[recent.length - limit];
          if (blocking !== undefined) next = Math.max(next, blocking + span);
        }
      }
      if (next === at) return at;
      at = next;
    }
  }

  record(now: number): void {
    this.hits.push(now);
    const longest = Math.max(0, ...this.windows.map((window) => window.seconds * 1000));
    while (this.hits.length > 0 && (this.hits[0] ?? Number.POSITIVE_INFINITY) <= now - longest) {
      this.hits.shift();
    }
  }
}
