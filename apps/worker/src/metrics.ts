import type { ResponseEvent } from "@lol/riot/client";

/** Contadores de uma janela de tempo. `takeWindow` devolve a janela e a zera. */
export interface MetricsWindow {
  readonly riotRequests: number;
  readonly riot429: number;
  readonly riot5xx: number;
  /** Latência média das respostas da Riot na janela, ou `null` se não houve resposta. */
  readonly avgLatencyMs: number | null;
  readonly jobsCompleted: number;
  /** Falhas de tentativa, inclusive as que ainda serão repetidas. */
  readonly jobsFailed: number;
}

export interface Metrics {
  /** Passe ao cliente Riot, em `onResponse`. */
  readonly riotResponse: (event: ResponseEvent) => void;
  readonly jobCompleted: () => void;
  readonly jobFailed: () => void;
  readonly takeWindow: () => MetricsWindow;
}

/** Contadores em memória do processo. Ficam no log periódico, sem exporter nesta fase. */
export function createMetrics(): Metrics {
  let riotRequests = 0;
  let riot429 = 0;
  let riot5xx = 0;
  let latencyTotalMs = 0;
  let jobsCompleted = 0;
  let jobsFailed = 0;

  return {
    riotResponse(event) {
      riotRequests += 1;
      latencyTotalMs += event.durationMs;
      if (event.status === 429) riot429 += 1;
      if (event.status >= 500) riot5xx += 1;
    },
    jobCompleted() {
      jobsCompleted += 1;
    },
    jobFailed() {
      jobsFailed += 1;
    },
    takeWindow() {
      const snapshot: MetricsWindow = {
        riotRequests,
        riot429,
        riot5xx,
        avgLatencyMs: riotRequests === 0 ? null : Math.round(latencyTotalMs / riotRequests),
        jobsCompleted,
        jobsFailed,
      };
      riotRequests = 0;
      riot429 = 0;
      riot5xx = 0;
      latencyTotalMs = 0;
      jobsCompleted = 0;
      jobsFailed = 0;
      return snapshot;
    },
  };
}
