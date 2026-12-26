import { Queue, UnrecoverableError, Worker } from "bullmq";
import type { Redis } from "ioredis";
import type { Logger } from "pino";
import type { RegionId } from "@lol/shared/regions";
import type { HandlerDeps } from "./ingestion/handlers";
import type { IngestJob } from "./ingestion/jobs";
import { jobIdFor } from "./ingestion/jobs";
import { isPermanentError, runIngestJob } from "./ingestion/run";
import { workerErrorCode } from "./log";
import type { Metrics } from "./metrics";

export const INGEST_QUEUE = "ingest";

/** Cada job guarda o `IngestJob` inteiro: o processador trata a união sem casts. */
export type IngestQueue = Queue<IngestJob, void, string>;

const ATTEMPTS = 3;
const BACKOFF_MS = 5_000;
/**
 * Idade mínima de um job falho antes de poder sair da fila. O BullMQ não remove no relógio:
 * a partir de 15 min, o job sai na próxima falha de outro job. Enquanto ele existir, o mesmo
 * jobId não é reenfileirado. Não corta as 3 tentativas, que acontecem antes. Ver DECISIONS, 029.
 */
export const FAILED_KEEP_SECONDS = 15 * 60;

export function createIngestQueue(connection: Redis, name = INGEST_QUEUE): IngestQueue {
  return new Queue<IngestJob, void, string>(name, {
    connection,
    defaultJobOptions: {
      attempts: ATTEMPTS,
      backoff: { type: "exponential", delay: BACKOFF_MS },
      removeOnComplete: true,
      removeOnFail: { age: FAILED_KEEP_SECONDS },
    },
  });
}

/** Enfileira um passo do pipeline. Se o jobId já está na fila, o BullMQ ignora a duplicata. */
export function createEnqueue(queue: IngestQueue): (job: IngestJob) => Promise<void> {
  return async (job) => {
    await queue.add(job.name, job, { jobId: jobIdFor(job) });
  };
}

const ENQUEUE_CHUNK = 500;

/**
 * Enfileira vários passos. Lista vazia não chama a fila. Blocos de 500.
 * jobId repetido, no mesmo lote ou já na fila, não duplica o trabalho.
 */
export function createEnqueueMany(
  queue: IngestQueue,
): (jobs: readonly IngestJob[]) => Promise<void> {
  return async (jobs) => {
    if (jobs.length === 0) return;
    for (let index = 0; index < jobs.length; index += ENQUEUE_CHUNK) {
      const group = jobs.slice(index, index + ENQUEUE_CHUNK);
      await queue.addBulk(
        group.map((job) => ({
          name: job.name,
          data: job,
          opts: { jobId: jobIdFor(job) },
        })),
      );
    }
  };
}

const REGION_SCHEDULER = /^(seed|aggregate)-(.+)$/;

/**
 * Tira da fila os agendadores `seed-*` e `aggregate-*` de regiões que saíram de
 * `INGEST_REGIONS`. Outros agendadores ficam. Cada fila tem um único conjunto de regiões.
 */
export async function removeWithdrawnRegionSchedulers(
  queue: IngestQueue,
  regions: ReadonlySet<string>,
): Promise<void> {
  const schedulers = await queue.getJobSchedulers();
  for (const scheduler of schedulers) {
    const match = REGION_SCHEDULER.exec(scheduler.key);
    if (match === null) continue;
    const region = match[2];
    if (region === undefined || regions.has(region)) continue;
    await queue.removeJobScheduler(scheduler.key);
  }
}

/**
 * Um agendador por região, que cria o job a cada `everyMs`. O upsert mantém um único agendador
 * por região, mesmo quando o worker reinicia.
 */
async function scheduleEachRegion(
  queue: IngestQueue,
  regions: readonly RegionId[],
  everyMs: number,
  toJob: (region: RegionId) => IngestJob,
): Promise<void> {
  for (const region of regions) {
    const job = toJob(region);
    await queue.upsertJobScheduler(
      `${job.name}-${region}`,
      { every: everyMs },
      { name: job.name, data: job },
    );
  }
}

/** Semente (LEAGUE-V4) por região. */
export function scheduleSeeds(
  queue: IngestQueue,
  regions: readonly RegionId[],
  everyMs: number,
): Promise<void> {
  return scheduleEachRegion(queue, regions, everyMs, (region): IngestJob => ({
    name: "seed",
    data: { region },
  }));
}

/** Agregação por patch, por região. */
export function scheduleAggregation(
  queue: IngestQueue,
  regions: readonly RegionId[],
  everyMs: number,
): Promise<void> {
  return scheduleEachRegion(queue, regions, everyMs, (region): IngestJob => ({
    name: "aggregate",
    data: { region },
  }));
}

export interface IngestWorkerOptions {
  readonly connection: Redis;
  readonly deps: HandlerDeps;
  readonly concurrency: number;
  readonly metrics: Metrics;
  readonly logger: Logger;
}

/**
 * Processa a fila `ingest`. Erros definitivos viram `UnrecoverableError` (sem nova tentativa);
 * os demais voltam para a fila com backoff exponencial.
 */
export function startIngestWorker(options: IngestWorkerOptions): Worker<IngestJob, void, string> {
  const { connection, deps, concurrency, metrics, logger } = options;

  const worker = new Worker<IngestJob, void, string>(
    INGEST_QUEUE,
    async (job) => {
      try {
        await runIngestJob(deps, job.data);
      } catch (error) {
        if (isPermanentError(error)) throw new UnrecoverableError(messageOf(error));
        throw error;
      }
    },
    { connection, concurrency },
  );

  worker.on("completed", () => {
    metrics.jobCompleted();
  });
  worker.on("failed", (job, error) => {
    metrics.jobFailed();
    const code = workerErrorCode(error);
    logger.warn(
      {
        job: job?.name,
        jobId: job?.id,
        attempt: job?.attemptsMade,
        err: error.message,
        ...(code === undefined ? {} : { code }),
      },
      "Tentativa de job falhou",
    );
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "Erro no worker da ingestão");
  });

  return worker;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
