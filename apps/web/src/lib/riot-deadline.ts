import { AsyncLocalStorage } from "node:async_hooks";
import { RiotBusyError } from "@lol/riot/errors";
import type { RateLimiter, SlotRequest } from "@lol/riot/limiter";

interface DeadlineStore {
  readonly deadlineMs: number;
}

const deadlineStore = new AsyncLocalStorage<DeadlineStore>();

/** Quanto falta do prazo da busca atual. Sem prazo, undefined. */
export function remainingDeadlineMs(now = Date.now()): number | undefined {
  const store = deadlineStore.getStore();
  if (store === undefined) return undefined;
  return store.deadlineMs - now;
}

/**
 * Corre `work` com prazo total. O limiter enxerga o tempo que falta, e o estouro vira
 * RiotBusyError, a mesma mensagem de ocupado da fila.
 */
export async function withDeadline<T>(ms: number, work: () => Promise<T>): Promise<T> {
  return withDeadlineUntil(Date.now() + ms, work);
}

export async function withDeadlineUntil<T>(deadlineMs: number, work: () => Promise<T>): Promise<T> {
  const remaining = deadlineMs - Date.now();
  if (remaining <= 0) throw new RiotBusyError("deadline");

  return deadlineStore.run({ deadlineMs }, async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new RiotBusyError("deadline")), remaining);
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  });
}

/** Encaminha ao limiter, cortando a espera pelo que falta do prazo total. */
export function withDeadlineLimiter(inner: RateLimiter): RateLimiter {
  return {
    acquire(request: SlotRequest) {
      const remaining = remainingDeadlineMs();
      if (remaining === undefined) return inner.acquire(request);
      if (remaining <= 0) return Promise.reject(new RiotBusyError());
      const maxWaitMs =
        request.maxWaitMs === undefined ? remaining : Math.min(request.maxWaitMs, remaining);
      return inner.acquire({ ...request, maxWaitMs });
    },
    observeAppLimit: (scope, windows) => inner.observeAppLimit(scope, windows),
    observeMethodLimit: (scope, method, windows) =>
      inner.observeMethodLimit(scope, method, windows),
    blockApp: (scope, until) => inner.blockApp(scope, until),
    blockMethod: (scope, method, until) => inner.blockMethod(scope, method, until),
    close: inner.close === undefined ? undefined : () => inner.close!(),
  };
}
