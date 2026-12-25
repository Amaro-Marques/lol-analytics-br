import { isRegionId } from "@lol/shared/regions";
import { RiotBusyError } from "./errors";
import { isKnownRiotMethod, limitScopeFor } from "./limit-scope";
import type { Priority, RateLimiter, SlotRequest } from "./limiter";
import { DEFAULT_WINDOWS, RateBucket, type RateWindow } from "./rate-limit";

export type { Priority, SlotRequest } from "./limiter";

const PRIORITY_ORDER: Record<Priority, number> = { user: 0, "user-bulk": 1, ingest: 2 };

interface Waiter {
  readonly region: string;
  readonly method: string;
  readonly priority: Priority;
  readonly seq: number;
  /** Epoch em ms. Ausente: espera sem prazo. */
  readonly deadline: number | undefined;
  readonly grant: () => void;
  readonly reject: (error: RiotBusyError) => void;
}

/**
 * Limiter em memória (decisão 033). Cada bucket é a string de escopo recebida em `observe*`/`block*`,
 * ou a que `acquire` deriva da plataforma e do método (`p:br1`, `r:americas`).
 * Entre os pedidos prontos, vence a prioridade; dentro da mesma prioridade, a ordem de chegada.
 * Um método bloqueado não segura os outros.
 */
export class RequestScheduler implements RateLimiter {
  private readonly appBuckets = new Map<string, RateBucket>();
  private readonly methodBuckets = new Map<string, RateBucket>();
  private readonly waiters: Waiter[] = [];
  private readonly now: () => number;
  /** Fração das janelas. 1 é o limite cheio; o fallback do site usa 0,3. */
  private readonly windowFactor: number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  constructor(now: () => number = Date.now, windowFactor = 1) {
    this.now = now;
    this.windowFactor = windowFactor;
  }

  /** Resolve quando a chamada já foi contabilizada nos buckets e pode ser enviada. */
  acquire(request: SlotRequest): Promise<void> {
    return new Promise<void>((grant, reject) => {
      const deadline = request.maxWaitMs === undefined ? undefined : this.now() + request.maxWaitMs;
      this.waiters.push({
        region: request.region,
        method: request.method,
        priority: request.priority,
        seq: this.seq++,
        deadline,
        grant,
        reject,
      });
      this.pump();
    });
  }

  observeAppLimit(scope: string, windows: readonly RateWindow[]): void {
    this.appBucket(scope).setWindows(this.scaleWindows(windows));
    this.pump();
  }

  observeMethodLimit(scope: string, method: string, windows: readonly RateWindow[]): void {
    this.methodBucket(scope, method).setWindows(this.scaleWindows(windows));
    this.pump();
  }

  blockApp(scope: string, until: number): void {
    this.appBucket(scope).block(until);
    this.pump();
  }

  blockMethod(scope: string, method: string, until: number): void {
    this.methodBucket(scope, method).block(until);
    this.pump();
  }

  private pump(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }

    this.waiters.sort(
      (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.seq - b.seq,
    );

    const now = this.now();
    let wakeAt = Number.POSITIVE_INFINITY;
    let index = 0;
    while (index < this.waiters.length) {
      const waiter = this.waiters[index];
      if (waiter === undefined) break;

      const scope = bucketScope(waiter.region, waiter.method);
      const readyAt = this.readyAt(scope, waiter.method, now);
      if (readyAt <= now) {
        this.appBucket(scope).record(now);
        this.methodBucket(scope, waiter.method).record(now);
        this.waiters.splice(index, 1);
        waiter.grant();
        continue;
      }

      if (waiter.deadline !== undefined && waiter.deadline <= now) {
        this.waiters.splice(index, 1);
        waiter.reject(new RiotBusyError());
        continue;
      }

      wakeAt = Math.min(wakeAt, readyAt);
      if (waiter.deadline !== undefined) wakeAt = Math.min(wakeAt, waiter.deadline);
      index += 1;
    }

    if (Number.isFinite(wakeAt)) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.pump();
      }, wakeAt - now);
    }
  }

  private readyAt(scope: string, method: string, now: number): number {
    return Math.max(
      this.appBucket(scope).nextAvailableAt(now),
      this.methodBucket(scope, method).nextAvailableAt(now),
    );
  }

  private appBucket(scope: string): RateBucket {
    let bucket = this.appBuckets.get(scope);
    if (bucket === undefined) {
      bucket = new RateBucket(this.scaleWindows(DEFAULT_WINDOWS));
      this.appBuckets.set(scope, bucket);
    }
    return bucket;
  }

  private methodBucket(scope: string, method: string): RateBucket {
    const key = `${scope}|${method}`;
    let bucket = this.methodBuckets.get(key);
    if (bucket === undefined) {
      bucket = new RateBucket(this.scaleWindows(DEFAULT_WINDOWS));
      this.methodBuckets.set(key, bucket);
    }
    return bucket;
  }

  /** O fator vale para as janelas padrão e para as que a Riot informar. */
  private scaleWindows(windows: readonly RateWindow[]): RateWindow[] {
    if (this.windowFactor === 1) return [...windows];
    return windows.map((window) => ({
      limit: Math.max(1, Math.floor(window.limit * this.windowFactor)),
      seconds: window.seconds,
    }));
  }
}

/** Mesma classe. O nome deixa claro que o limite vale só para este processo. */
export { RequestScheduler as LocalRateLimiter };

/**
 * Método conhecido vira escopo de host. Método fora da tabela mantém a string recebida,
 * para os testes que usam uma chave opaca continuarem válidos.
 */
function bucketScope(region: string, method: string): string {
  if (isRegionId(region) && isKnownRiotMethod(method)) return limitScopeFor(region, method);
  return region;
}
