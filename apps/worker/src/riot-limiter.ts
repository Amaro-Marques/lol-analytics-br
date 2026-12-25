import { RedisRateLimiter, limiterNamespace, type LimiterStore } from "@lol/riot/redis-limiter";
import { Redis } from "ioredis";
import type { Logger } from "pino";

const COMMAND_TIMEOUT_MS = 500;
const CONNECT_TIMEOUT_MS = 5_000;

/**
 * Limiter da Riot do worker: Redis compartilhado, sem fallback. Conexão própria, porque a do
 * BullMQ usa `maxRetriesPerRequest: null` e um comando pendurado não voltaria.
 */
export function createWorkerRiotLimiter(options: {
  readonly apiKey: string;
  readonly redisUrl: string;
  readonly logger: Pick<Logger, "warn">;
}): { limiter: RedisRateLimiter; close: () => Promise<void> } {
  const redis = new Redis(options.redisUrl, {
    maxRetriesPerRequest: 1,
    connectTimeout: CONNECT_TIMEOUT_MS,
    commandTimeout: COMMAND_TIMEOUT_MS,
    enableOfflineQueue: false,
    lazyConnect: true,
  });
  // Sem este ouvinte o ioredis emite "Unhandled error event" a cada reconexão.
  // O aviso de queda continua saindo só do onOutage, uma vez por queda.
  redis.on("error", () => undefined);

  const store: LimiterStore = {
    async run(script, keys, args) {
      if (redis.status === "wait") await redis.connect();
      else if (redis.status !== "ready") {
        await new Promise<void>((resolve, reject) => {
          const onReady = () => {
            redis.off("error", onError);
            resolve();
          };
          const onError = (error: Error) => {
            redis.off("ready", onReady);
            reject(error);
          };
          redis.once("ready", onReady);
          redis.once("error", onError);
        });
      }
      return redis.eval(script, keys.length, ...keys, ...args);
    },
  };

  const limiter = new RedisRateLimiter({
    store,
    namespace: limiterNamespace(options.apiKey),
    onOutage: () => {
      options.logger.warn("Redis do limite da Riot indisponível; o worker espera e tenta de novo");
    },
  });

  return {
    limiter,
    close: async () => {
      if (redis.status === "ready") {
        try {
          await redis.quit();
          return;
        } catch {
          redis.disconnect();
          return;
        }
      }
      redis.disconnect();
    },
  };
}
