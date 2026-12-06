import { Redis } from "ioredis";

let client: Redis | undefined;

/** Conexão Redis do web, criada na primeira chamada. Só serve de cache. */
function getRedis(): Redis {
  if (client === undefined) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL não definida");
    // Poucas tentativas: se o Redis cair, a página segue sem cache em vez de esperar.
    client = new Redis(url, { maxRetriesPerRequest: 1 });
  }
  return client;
}

/**
 * Cargas em andamento por chave. Duas renderizações que pedem a mesma chave ao mesmo tempo
 * esperam a mesma chamada à Riot, em vez de gastar o limite duas vezes. Os dados são públicos e
 * iguais para qualquer visitante, então compartilhar entre requisições é seguro.
 */
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Lê do Redis ou carrega e grava com validade em segundos. Se o Redis falhar, carrega direto:
 * o cache não derruba a página. Erros de `load` não são gravados.
 */
export function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending as Promise<T>;

  const promise = readThrough(key, ttlSeconds, load).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

async function readThrough<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const redis = getRedis();

  try {
    const hit = await redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch (error) {
    console.warn("Redis indisponível na leitura do cache", { key, error });
  }

  const value = await load();

  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch (error) {
    console.warn("Redis indisponível na gravação do cache", { key, error });
  }
  return value;
}
