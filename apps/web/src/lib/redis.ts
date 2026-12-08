import { Redis } from "ioredis";

let client: Redis | undefined;

/** Conexão Redis do web, criada na primeira chamada. Só serve de cache. */
function getRedis(): Redis {
  if (client === undefined) {
    const url = process.env.REDIS_URL;
    if (!url) throw new Error("REDIS_URL não definida");
    // Comando não entra em fila enquanto o Redis está fora: a página segue sem cache.
    client = new Redis(url, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2_000,
      enableOfflineQueue: false,
    });
  }
  return client;
}

let unavailableLogged = false;

/** Quanto esperar a primeira conexão. Redis já fora do ar não espera de novo. */
const CONNECT_WAIT_MS = 400;

/** Fora do fluxo que estreita `status`: ele muda enquanto a conexão abre. */
function isReady(redis: Redis): boolean {
  return redis.status === "ready";
}

function openRedis(): Redis | null {
  try {
    return getRedis();
  } catch (error) {
    if (!unavailableLogged) {
      unavailableLogged = true;
      console.warn("Redis indisponível; a página segue sem cache", { error });
    }
    return null;
  }
}

/**
 * Cliente pronto, ou null. Na primeira conexão espera pouco, para gravar o que acabou de buscar.
 * Se o Redis já caiu, não espera: a página segue na hora.
 */
async function readyRedis(): Promise<Redis | null> {
  const redis = openRedis();
  if (redis === null || redis.status === "ready") return redis;
  // "connect" é o TCP aberto, ainda sem o ready. "reconnecting" não espera: o Redis já caiu.
  if (redis.status !== "wait" && redis.status !== "connecting" && redis.status !== "connect") {
    return null;
  }

  const becameReady = await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ready: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      redis.off("ready", onReady);
      redis.off("end", onEnd);
      resolve(ready);
    };
    const onReady = () => finish(true);
    const onEnd = () => finish(false);
    const timer = setTimeout(() => finish(false), CONNECT_WAIT_MS);
    redis.once("ready", onReady);
    redis.once("end", onEnd);
    if (isReady(redis)) finish(true);
  });

  return becameReady && isReady(redis) ? redis : null;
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
  const redis = await readyRedis();

  if (redis !== null) {
    try {
      const hit = await redis.get(key);
      if (hit !== null) {
        const parsed = parseCachedJson<T>(hit);
        if (parsed.ok) return parsed.value;
        console.warn("Cache Redis com JSON inválido; buscando de novo", { key });
      }
    } catch (error) {
      console.warn("Redis indisponível na leitura do cache", { key, error });
    }
  }

  const value = await load();

  const writer = redis !== null && isReady(redis) ? redis : await readyRedis();
  if (writer !== null) {
    try {
      await writer.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (error) {
      console.warn("Redis indisponível na gravação do cache", { key, error });
    }
  }
  return value;
}

/**
 * JSON guardado no cache. `null` é valor válido (jogador fora de partida). JSON quebrado não é:
 * a página busca de novo em vez de quebrar.
 */
function parseCachedJson<T>(raw: string): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(raw) as T };
  } catch {
    return { ok: false };
  }
}
