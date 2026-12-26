import { createRiotClient } from "@lol/riot/client";
import { createWorkerRiotLimiter } from "./riot-limiter";
import { createDb } from "@lol/db/client";
import { parseServerEnv } from "@lol/shared/env";
import { Redis } from "ioredis";
import { createWorkerLogger } from "./log";

import { createItemGroupsLoader } from "./aggregation/items";
import { DEFAULT_INGEST_CONFIG } from "./config";
import type { HandlerDeps } from "./ingestion/handlers";
import { createMetrics } from "./metrics";
import {
  createEnqueue,
  createEnqueueMany,
  createIngestQueue,
  removeWithdrawnRegionSchedulers,
  scheduleAggregation,
  scheduleSeeds,
  startIngestWorker,
} from "./queue";
import { refuseWorkerE2e } from "./refuse-e2e";
import { startReporter } from "./reporter";

const logger = createWorkerLogger("worker");
const REPORT_INTERVAL_MS = 60_000;

/**
 * Composição do worker: conexões, cliente Riot, fila, agendador de sementes e relatório.
 * O limite da Riot fica no Redis, compartilhado com o site.
 */
async function main(): Promise<void> {
  refuseWorkerE2e();
  const env = parseServerEnv(process.env);
  const config = DEFAULT_INGEST_CONFIG;

  const metrics = createMetrics();
  const { db, close: closeDb } = createDb(env.DATABASE_URL, config.concurrency);
  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const riotLimit = createWorkerRiotLimiter({
    apiKey: env.RIOT_API_KEY,
    redisUrl: env.RIOT_LIMIT_REDIS_URL ?? env.REDIS_URL,
    logger,
  });
  const riot = createRiotClient({
    apiKey: env.RIOT_API_KEY,
    limiter: riotLimit.limiter,
    onResponse: metrics.riotResponse,
  });
  const queue = createIngestQueue(connection);
  const enqueue = createEnqueue(queue);
  const regions = new Set(env.INGEST_REGIONS);

  const deps: HandlerDeps = {
    db,
    riot,
    enqueue,
    enqueueMany: createEnqueueMany(queue),
    config,
    minTier: env.INGEST_MIN_TIER,
    now: () => new Date(),
    itemGroups: createItemGroupsLoader((patch, error) => {
      logger.warn({ patch, err: error }, "Data Dragon indisponível; builds do patch mantidas");
    }),
    regions,
    log: logger,
  };

  const worker = startIngestWorker({
    connection,
    deps,
    concurrency: config.concurrency,
    metrics,
    logger,
  });
  await removeWithdrawnRegionSchedulers(queue, regions);
  await scheduleSeeds(queue, env.INGEST_REGIONS, config.seedIntervalMs);
  await scheduleAggregation(queue, env.INGEST_REGIONS, config.aggregateIntervalMs);
  // O agendador só cria o primeiro job após um intervalo: um job imediato deixa dados disponíveis
  // logo após o boot.
  for (const region of env.INGEST_REGIONS) {
    await enqueue({ name: "seed", data: { region } });
    await enqueue({ name: "aggregate", data: { region } });
  }
  const stopReporter = startReporter({
    queue,
    metrics,
    logger,
    intervalMs: REPORT_INTERVAL_MS,
  });

  logger.info(
    {
      regions: env.INGEST_REGIONS,
      minTier: env.INGEST_MIN_TIER,
      concurrency: config.concurrency,
    },
    "Worker de ingestão iniciado",
  );

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    logger.info({ signal }, "Encerrando o worker de ingestão");
    stopReporter();
    try {
      // close() espera os jobs em andamento terminarem antes de fechar as conexões.
      await worker.close();
      await queue.close();
      await connection.quit();
      try {
        await riotLimit.close();
      } finally {
        await closeDb();
      }
    } catch (error) {
      logger.error({ err: error }, "Falha ao encerrar o worker");
      process.exitCode = 1;
    }
  };

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => {
      void shutdown(signal);
    });
  }
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, "Falha ao iniciar o worker");
  process.exitCode = 1;
});
