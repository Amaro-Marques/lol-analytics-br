import { DEFAULT_WINDOWS, RateBucket, type RateWindow } from "./rate-limit";

/** `user` (busca, live game) sai antes de `ingest` (ingestão em lote). */
export type Priority = "user" | "ingest";

const PRIORITY_ORDER: Record<Priority, number> = { user: 0, ingest: 1 };

export interface SlotRequest {
  /** Plataforma (ex.: `br1`). Cada região tem seus próprios limites. */
  readonly region: string;
  /** Template do endpoint (ex.: `match-v5/match`). Limites de método são por endpoint. */
  readonly method: string;
  readonly priority: Priority;
}

interface Waiter extends SlotRequest {
  readonly seq: number;
  readonly grant: () => void;
}

/**
 * Concede chamadas à Riot respeitando o bucket de app (uma por região) e o de método (uma por
 * região e endpoint). Entre os pedidos prontos, vence a prioridade; dentro da mesma prioridade,
 * a ordem de chegada. Um método bloqueado não segura os outros.
 */
export class RequestScheduler {
  private readonly appBuckets = new Map<string, RateBucket>();
  private readonly methodBuckets = new Map<string, RateBucket>();
  private readonly waiters: Waiter[] = [];
  private readonly now: () => number;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** Resolve quando a chamada já foi contabilizada nos buckets e pode ser enviada. */
  acquire(request: SlotRequest): Promise<void> {
    return new Promise<void>((grant) => {
      this.waiters.push({ ...request, seq: this.seq++, grant });
      this.pump();
    });
  }

  observeAppLimit(region: string, windows: readonly RateWindow[]): void {
    this.appBucket(region).setWindows(windows);
    this.pump();
  }

  observeMethodLimit(region: string, method: string, windows: readonly RateWindow[]): void {
    this.methodBucket(region, method).setWindows(windows);
    this.pump();
  }

  blockApp(region: string, until: number): void {
    this.appBucket(region).block(until);
    this.pump();
  }

  blockMethod(region: string, method: string, until: number): void {
    this.methodBucket(region, method).block(until);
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

      const readyAt = this.readyAt(waiter, now);
      if (readyAt > now) {
        wakeAt = Math.min(wakeAt, readyAt);
        index += 1;
        continue;
      }

      this.appBucket(waiter.region).record(now);
      this.methodBucket(waiter.region, waiter.method).record(now);
      this.waiters.splice(index, 1);
      waiter.grant();
    }

    if (Number.isFinite(wakeAt)) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.pump();
      }, wakeAt - now);
    }
  }

  private readyAt(waiter: SlotRequest, now: number): number {
    return Math.max(
      this.appBucket(waiter.region).nextAvailableAt(now),
      this.methodBucket(waiter.region, waiter.method).nextAvailableAt(now),
    );
  }

  private appBucket(region: string): RateBucket {
    let bucket = this.appBuckets.get(region);
    if (bucket === undefined) {
      bucket = new RateBucket(DEFAULT_WINDOWS);
      this.appBuckets.set(region, bucket);
    }
    return bucket;
  }

  private methodBucket(region: string, method: string): RateBucket {
    const key = `${region}|${method}`;
    let bucket = this.methodBuckets.get(key);
    if (bucket === undefined) {
      bucket = new RateBucket(DEFAULT_WINDOWS);
      this.methodBuckets.set(key, bucket);
    }
    return bucket;
  }
}
