import type { Logger } from "pino";
import type { Metrics } from "./metrics";
import type { IngestQueue } from "./queue";

export interface ReporterOptions {
  readonly queue: IngestQueue;
  readonly metrics: Metrics;
  readonly logger: Logger;
  readonly intervalMs: number;
}

/**
 * Registra a cada `intervalMs` as taxas da janela (Riot, jobs) e o backlog da fila. Devolve a
 * função que para o relatório.
 */
export function startReporter(options: ReporterOptions): () => void {
  const { queue, metrics, logger, intervalMs } = options;
  const minutes = intervalMs / 60_000;

  async function report(): Promise<void> {
    const snapshot = metrics.takeWindow();
    try {
      const backlog = await queue.getJobCounts("waiting", "delayed", "active", "failed");
      logger.info(
        { ...snapshot, jobsPerMin: snapshot.jobsCompleted / minutes, backlog },
        "Métricas da ingestão",
      );
    } catch (error) {
      logger.warn({ err: error }, "Não foi possível ler o backlog da fila");
    }
  }

  const timer = setInterval(() => {
    void report();
  }, intervalMs);
  return () => clearInterval(timer);
}
