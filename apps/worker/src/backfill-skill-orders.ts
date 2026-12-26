import { createDb } from "@lol/db/client";
import {
  clearAggregateCursors,
  findMatchesWithoutSkillOrder,
  saveSkillOrders,
} from "@lol/db/ingestion";
import { createRiotClient } from "@lol/riot/client";
import { RiotApiError } from "@lol/riot/errors";
import { parseServerEnv } from "@lol/shared/env";
import { skillOrdersFrom } from "./ingestion/map-match";
import { createWorkerLogger } from "./log";
import { createWorkerRiotLimiter } from "./riot-limiter";

const logger = createWorkerLogger("backfill-skill-orders");
/** Pedidos em voo ao mesmo tempo. O limite da Riot é controlado pelo cliente. */
const CONCURRENCY = 4;
const PROGRESS_EVERY = 100;

/**
 * Busca a timeline das partidas já gravadas sem ordem de habilidades e preenche a ordem de cada
 * participante. Idempotente: rodar de novo só pega o que faltou. Usa a mesma chave da Riot do
 * worker e o mesmo limite no Redis: os dois podem rodar juntos, só fica mais lento.
 * Se o comando for interrompido, ou se uma agregação estiver rodando quando ele terminar, rode
 * o backfill de novo: o marco pode ficar em dia com builds velhas.
 *
 * Uso: pnpm --filter @lol/worker backfill:skill-orders
 */
async function main(): Promise<void> {
  const env = parseServerEnv(process.env);
  const { db, close } = createDb(env.DATABASE_URL, CONCURRENCY);
  const riotLimit = createWorkerRiotLimiter({
    apiKey: env.RIOT_API_KEY,
    redisUrl: env.RIOT_LIMIT_REDIS_URL ?? env.REDIS_URL,
    logger,
  });
  const riot = createRiotClient({ apiKey: env.RIOT_API_KEY, limiter: riotLimit.limiter });

  try {
    for (const region of env.INGEST_REGIONS) {
      const matchIds = await findMatchesWithoutSkillOrder(db, region);
      logger.info({ region, matches: matchIds.length }, "Partidas sem ordem de habilidades");

      const counts = { saved: 0, missing: 0, failed: 0 };
      let next = 0;
      const startedAt = Date.now();

      const work = async (): Promise<void> => {
        for (let matchId = matchIds[next++]; matchId !== undefined; matchId = matchIds[next++]) {
          try {
            const timeline = await riot.getMatchTimeline({ region, matchId, priority: "ingest" });
            await saveSkillOrders(db, matchId, skillOrdersFrom(timeline));
            counts.saved += 1;
          } catch (error) {
            if (error instanceof RiotApiError && error.status === 404) {
              counts.missing += 1;
            } else {
              counts.failed += 1;
              logger.warn({ matchId, err: error }, "Falha ao ler a timeline");
            }
          }

          const done = counts.saved + counts.missing + counts.failed;
          if (done % PROGRESS_EVERY === 0) {
            const minutes = (Date.now() - startedAt) / 60_000;
            logger.info({ region, done, total: matchIds.length, ...counts, minutes }, "Progresso");
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, work));

      // A ordem de habilidades muda as builds sem alterar `ingested_at`. Sem zerar o marco, a
      // agregação pularia o patch e as opções de habilidade ficariam velhas.
      await clearAggregateCursors(db, region);
      logger.info({ region, total: matchIds.length, ...counts }, "Backfill concluído");
    }
  } finally {
    try {
      await riotLimit.close();
    } finally {
      await close();
    }
  }
}

main().catch((error: unknown) => {
  logger.fatal({ err: error }, "Falha no backfill");
  process.exitCode = 1;
});
