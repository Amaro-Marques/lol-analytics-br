import type { RegionId } from "@lol/shared/regions";
import type { LimitScope } from "./limit-scope";
import type { RateWindow } from "./rate-limit";

export type { LimitScope };

/** `user` sai antes de `user-bulk`, que sai antes de `ingest`. */
export type Priority = "user" | "user-bulk" | "ingest";

export interface SlotRequest {
  /** Plataforma. O limiter deriva o escopo de host a partir dela e do método. */
  readonly region: RegionId;
  /** Template do endpoint (ex.: `match-v5/match`). */
  readonly method: string;
  readonly priority: Priority;
  /** Se não conceder até aqui, rejeita com RiotBusyError. Ausente = espera sem limite. */
  readonly maxWaitMs?: number;
}

/**
 * Concede chamadas à Riot. `observe*` e `block*` recebem o escopo de host (`p:br1`, `r:americas`).
 * O RequestScheduler ainda aceita `string`, para uma chave opaca continuar válida nos testes.
 */
export interface RateLimiter {
  acquire(request: SlotRequest): Promise<void>;
  observeAppLimit(scope: LimitScope, windows: readonly RateWindow[]): void | Promise<void>;
  observeMethodLimit(
    scope: LimitScope,
    method: string,
    windows: readonly RateWindow[],
  ): void | Promise<void>;
  /** `until` é epoch em ms. */
  blockApp(scope: LimitScope, until: number): void | Promise<void>;
  blockMethod(scope: LimitScope, method: string, until: number): void | Promise<void>;
  close?(): Promise<void>;
}

export { RequestScheduler, RequestScheduler as LocalRateLimiter } from "./scheduler";
