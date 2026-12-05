import pino from "pino";

import { parseServerEnv } from "@lol/shared/env";

const logger = pino({ name: "worker", level: "info" });

/**
 * Bootstrap do worker. Fase 0: valida a configuração e encerra.
 * A Fase 2 cria as filas BullMQ (por região) e o pipeline de ingestão.
 */
function main(): void {
  const env = parseServerEnv(process.env);

  logger.info(
    { regions: env.INGEST_REGIONS, minTier: env.INGEST_MIN_TIER },
    "Configuração do worker validada",
  );
  logger.info("Fase 0 concluída: nenhum job de ingestão configurado ainda");
}

try {
  main();
} catch (error) {
  logger.fatal({ err: error }, "Falha ao iniciar o worker");
  process.exitCode = 1;
}
