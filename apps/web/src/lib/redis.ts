import { Redis } from "ioredis";

let client: Redis | undefined;
let redisOutageLogged = false;

/** Conexão Redis do web, criada na primeira chamada. Cache e limite da Riot. */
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
    // Um aviso por queda. Sem URL nem senha: o objeto do erro pode trazer a conexão.
    client.on("error", (error: unknown) => {
      if (redisOutageLogged) return;
      redisOutageLogged = true;
      // Só o código: a mensagem e o objeto podem trazer URL ou senha.
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : undefined;
      if (code === undefined) console.warn("Redis indisponível; a página segue sem cache");
      else console.warn("Redis indisponível; a página segue sem cache", { code });
    });
    client.on("ready", () => {
      redisOutageLogged = false;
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
 * Lê do Redis ou carrega e grava com validade em segundos. Erros de `load` não são gravados.
 * Se o Redis falhar na leitura, o cache não derruba a página: responde `loadWithoutRedis`
 * (por padrão, o próprio `load`) e nada é gravado.
 */
export function cached<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
  loadWithoutRedis: () => Promise<T> = load,
): Promise<T> {
  const pending = inFlight.get(key);
  if (pending !== undefined) return pending as Promise<T>;

  const promise = readThrough(key, ttlSeconds, load, loadWithoutRedis).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, promise);
  return promise;
}

/** Valor guardado, ou `miss`. Lança se o Redis não responder. */
async function lookup<T>(
  redis: Redis,
  key: string,
): Promise<{ ok: true; value: T } | { ok: false }> {
  const hit = await redis.get(key);
  if (hit === null) return { ok: false };
  const parsed = parseCachedJson<T>(hit);
  if (!parsed.ok) console.warn("Cache Redis com JSON inválido; buscando de novo", { key });
  return parsed;
}

async function readThrough<T>(
  key: string,
  ttlSeconds: number,
  load: () => Promise<T>,
  loadWithoutRedis: () => Promise<T>,
): Promise<T> {
  const redis = await readyRedis();
  if (redis === null) return loadWithoutRedis();

  try {
    const hit = await lookup<T>(redis, key);
    if (hit.ok) return hit.value;
  } catch (error) {
    console.warn("Redis indisponível na leitura do cache", { key, error });
    return loadWithoutRedis();
  }

  const value = await load();

  const writer = isReady(redis) ? redis : await readyRedis();
  if (writer !== null) {
    try {
      await writer.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (error) {
      console.warn("Redis indisponível na gravação do cache", { key, error });
    }
  }
  return value;
}

/** O Redis não respondeu a uma operação que não pode seguir sem ele. */
export class CacheUnavailableError extends Error {
  constructor(cause?: unknown) {
    super("Redis indisponível.", { cause });
    this.name = "CacheUnavailableError";
  }
}

async function withRedis<T>(operation: (redis: Redis) => Promise<T>): Promise<T> {
  const redis = await readyRedis();
  if (redis === null) throw new CacheUnavailableError();
  try {
    return await operation(redis);
  } catch (error) {
    throw new CacheUnavailableError(error);
  }
}

/** Só lê. `undefined` quando não há valor ou o Redis não respondeu. */
export async function readCache<T>(key: string): Promise<T | undefined> {
  try {
    const hit = await withRedis((redis) => lookup<T>(redis, key));
    return hit.ok ? hit.value : undefined;
  } catch (error) {
    console.warn("Redis indisponível na leitura do cache", { key, error });
    return undefined;
  }
}

/** Grava por cima do que houver. Lança CacheUnavailableError se não conseguir. */
export async function writeCache(key: string, ttlSeconds: number, value: unknown): Promise<void> {
  await withRedis((redis) => redis.set(key, JSON.stringify(value), "EX", ttlSeconds));
}

export type IntervalClaim =
  { readonly claimed: true } | { readonly claimed: false; readonly waitMs: number };

/**
 * Reserva o intervalo de uma chave para um só chamador, entre todos os visitantes. A reserva não é
 * devolvida: vence sozinha. Lança CacheUnavailableError se não conseguir.
 */
export function claimInterval(key: string, seconds: number): Promise<IntervalClaim> {
  return withRedis(async (redis): Promise<IntervalClaim> => {
    if ((await redis.set(key, "1", "EX", seconds, "NX")) === "OK") return { claimed: true };
    // Negativo: a reserva venceu entre os dois comandos.
    return { claimed: false, waitMs: Math.max(0, await redis.pttl(key)) };
  });
}

const LIMITER_COMMAND_TIMEOUT_MS = 500;

/**
 * EVAL do teto por visitante. Null quando o Redis não responde: sem teto por visitante.
 */
export async function evalVisitorScript(
  script: string,
  keys: readonly string[],
  args: readonly string[],
): Promise<readonly unknown[] | null> {
  const redis = await readyRedis();
  if (redis === null) return null;
  try {
    const result = await redis.eval(script, keys.length, ...keys, ...args);
    return Array.isArray(result) ? result : null;
  } catch (error) {
    console.warn("Redis indisponível no teto por visitante", { error });
    return null;
  }
}

/**
 * EVAL do limiter da Riot, na mesma conexão do cache. Rejeita se o Redis não responder em 500 ms,
 * para o site cair no limite local conservador.
 */
export async function evalLimiterScript(
  script: string,
  keys: readonly string[],
  args: readonly string[],
): Promise<unknown> {
  const redis = await readyRedis();
  if (redis === null) throw new Error("Redis do limite indisponível");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      redis.eval(script, keys.length, ...keys, ...args),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Redis do limite não respondeu a tempo")),
          LIMITER_COMMAND_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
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
