import { createHash } from "node:crypto";
import { isRegionId } from "@lol/shared/regions";
import { RiotBusyError } from "./errors";
import { isKnownRiotMethod, limitScopeFor } from "./limit-scope";
import type { LimitScope, Priority, RateLimiter, SlotRequest } from "./limiter";
import { DEFAULT_WINDOWS, type RateWindow } from "./rate-limit";

/** Parte de cada janela que a classe pode ocupar, contando tudo que já foi concedido. */
export const PRIORITY_SHARE: Readonly<Record<Priority, number>> = {
  user: 1,
  "user-bulk": 0.75,
  ingest: 0.6,
};

const COMMAND_TIMEOUT_MS = 500;
const FALLBACK_HOLD_MS = 5_000;
const WORKER_RETRY_MS = 1_000;
const WORKER_GIVE_UP_MS = 30_000;
const INGEST_MIN_GAP_MS = 1_000;
const OBSERVE_RESEND_MS = 6 * 60 * 60 * 1_000;
const WAIT_JITTER_MS = 50;
const PRIORITY_ORDER: Record<Priority, number> = { user: 0, "user-bulk": 1, ingest: 2 };

/** A janela dura 250 ms a mais que a da Riot para o atraso entre conceder e enviar não juntar o fim de uma leva com o começo da seguinte. */
export const WINDOW_MARGIN_MS = 250;

/**
 * Store atômico do limiter. `@lol/riot` não depende de ioredis: o site e o worker passam
 * a conexão. `run` rejeita se o Redis não responder a tempo.
 */
export interface LimiterStore {
  run(script: string, keys: readonly string[], args: readonly string[]): Promise<unknown>;
}

export interface RedisRateLimiterOptions {
  readonly store: LimiterStore;
  /** Separa chaves da Riot diferentes. Use limiterNamespace(apiKey). */
  readonly namespace: string;
  /** Usado enquanto o Redis não responde. Ausente: o pedido espera o Redis. */
  readonly fallback?: RateLimiter;
  /** Só para testes. Ausente: vale o TIME do Redis. */
  readonly clock?: () => number;
  /** Só para testes. Ausente: vale WINDOW_MARGIN_MS. */
  readonly windowMarginMs?: number;
  /** Um aviso por queda, não por chamada. Sem URL nem segredo. */
  readonly onOutage?: (error: unknown) => void;
}

/** 12 primeiros hex do SHA-256 da chave. Preview e Production com a mesma chave compartilham o limite. */
export function limiterNamespace(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex").slice(0, 12);
}

export function limiterKey(namespace: string, scope: string): string {
  return `riot-limit:v1:${namespace}:${scope}`;
}

/**
 * Um script por operação. Só TIME (ou o relógio de teste), um GET e no máximo um SET PX.
 * Lista vazia no cjson vira objeto: `asList` trata `{}` como lista vazia.
 */
export const LIMITER_SCRIPT = `
local function asList(value)
  if type(value) ~= "table" then return {} end
  if value[1] ~= nil then return value end
  return {}
end

local function nowMs()
  if ARGV[2] ~= nil and ARGV[2] ~= "" then
    return tonumber(ARGV[2])
  end
  local t = redis.call("TIME")
  return tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
end

local margin = tonumber(ARGV[#ARGV]) or 250

local function defaultWindows()
  return { {20, 1}, {100, 120} }
end

local function bucket(windows)
  return { w = windows, h = {}, b = 0 }
end

local function loadState()
  local raw = redis.call("GET", KEYS[1])
  if not raw then
    return { app = bucket(defaultWindows()), m = {} }
  end
  local state = cjson.decode(raw)
  if type(state) ~= "table" then
    return { app = bucket(defaultWindows()), m = {} }
  end
  if type(state.app) ~= "table" then state.app = bucket(defaultWindows()) end
  state.app.w = asList(state.app.w)
  if #state.app.w == 0 then state.app.w = defaultWindows() end
  state.app.h = asList(state.app.h)
  state.app.b = tonumber(state.app.b) or 0
  if type(state.m) ~= "table" then state.m = {} end
  return state
end

local function longestMs(windows)
  local longest = 0
  for _, window in ipairs(windows) do
    local span = (tonumber(window[2]) or 0) * 1000 + margin
    if span > longest then longest = span end
  end
  return longest
end

local function prune(hits, now, windows)
  local keepAfter = now - longestMs(windows)
  local kept = {}
  for _, stamp in ipairs(hits) do
    if stamp > keepAfter then kept[#kept + 1] = stamp end
  end
  return kept
end

local function classLimit(limit, share)
  return math.max(1, math.floor(limit * share))
end

local function nextSlot(hits, windows, share, blockedUntil, now)
  local at = now
  if blockedUntil > at then at = blockedUntil end
  for _ = 1, 8 do
    local moved = at
    for _, window in ipairs(windows) do
      local limit = classLimit(tonumber(window[1]) or 1, share)
      local span = (tonumber(window[2]) or 1) * 1000 + margin
      local recent = {}
      for _, stamp in ipairs(hits) do
        if stamp > at - span then recent[#recent + 1] = stamp end
      end
      if #recent >= limit then
        local blocking = recent[#recent - limit + 1]
        if blocking ~= nil then
          local ready = blocking + span
          if ready > moved then moved = ready end
        end
      end
    end
    if moved == at then return at end
    at = moved
  end
  return at
end

local function ttlMs(state, now)
  local longest = longestMs(state.app.w)
  local blockLeft = math.max(0, (state.app.b or 0) - now)
  for _, methodBucket in pairs(state.m) do
    if type(methodBucket) == "table" then
      local span = longestMs(asList(methodBucket.w))
      if span > longest then longest = span end
      local left = math.max(0, (tonumber(methodBucket.b) or 0) - now)
      if left > blockLeft then blockLeft = left end
    end
  end
  local day = 24 * 60 * 60 * 1000
  local ttl = longest
  if blockLeft > ttl then ttl = blockLeft end
  if day > ttl then ttl = day end
  return ttl
end

local function save(state, now)
  redis.call("SET", KEYS[1], cjson.encode(state), "PX", ttlMs(state, now))
end

local function methodBucket(state, method)
  local current = state.m[method]
  if type(current) ~= "table" then
    current = bucket(defaultWindows())
    state.m[method] = current
  end
  current.w = asList(current.w)
  if #current.w == 0 then current.w = defaultWindows() end
  current.h = asList(current.h)
  current.b = tonumber(current.b) or 0
  return current
end

local now = nowMs()
local state = loadState()
state.app.h = prune(state.app.h, now, state.app.w)
for method, methodState in pairs(state.m) do
  if type(methodState) == "table" then
    methodState.w = asList(methodState.w)
    methodState.h = prune(asList(methodState.h), now, methodState.w)
    state.m[method] = methodState
  end
end

local op = ARGV[1]

if op == "observe_app" then
  local windows = cjson.decode(ARGV[3])
  state.app.w = asList(windows)
  save(state, now)
  return "ok"
end

if op == "observe_method" then
  local method = ARGV[3]
  local windows = cjson.decode(ARGV[4])
  local current = methodBucket(state, method)
  current.w = asList(windows)
  save(state, now)
  return "ok"
end

if op == "block_app" then
  local remain = tonumber(ARGV[3]) or 0
  local untilTs = now + math.max(0, remain)
  if untilTs > state.app.b then state.app.b = untilTs end
  save(state, now)
  return "ok"
end

if op == "block_method" then
  local method = ARGV[3]
  local remain = tonumber(ARGV[4]) or 0
  local current = methodBucket(state, method)
  local untilTs = now + math.max(0, remain)
  if untilTs > current.b then current.b = untilTs end
  save(state, now)
  return "ok"
end

-- acquire: ARGV[3] método, ARGV[4] prioridade, ARGV[5] quantas vagas pedir
local method = ARGV[3]
local share = tonumber(ARGV[4]) or 1
local want = tonumber(ARGV[5]) or 1
local methodState = methodBucket(state, method)
local granted = 0
while granted < want do
  local appAt = nextSlot(state.app.h, state.app.w, share, state.app.b, now)
  local methodAt = nextSlot(methodState.h, methodState.w, share, methodState.b, now)
  local ready = appAt
  if methodAt > ready then ready = methodAt end
  if ready > now then break end
  state.app.h[#state.app.h + 1] = now
  methodState.h[#methodState.h + 1] = now
  granted = granted + 1
end

local waitMs = 0
if granted < want then
  local appAt = nextSlot(state.app.h, state.app.w, share, state.app.b, now)
  local methodAt = nextSlot(methodState.h, methodState.w, share, methodState.b, now)
  local ready = appAt
  if methodAt > ready then ready = methodAt end
  waitMs = math.max(0, ready - now)
end

if granted > 0 then
  save(state, now)
end

return cjson.encode({ granted = granted, waitMs = waitMs })
`;

interface Waiter {
  readonly region: string;
  readonly method: string;
  readonly priority: Priority;
  readonly seq: number;
  readonly deadline: number | undefined;
  readonly startedAt: number;
  sawRedis: boolean;
  readonly grant: () => void;
  readonly reject: (error: RiotBusyError) => void;
}

/**
 * Limite da Riot compartilhado entre site e worker (decisão 039). A fila local segue
 * user, user-bulk, ingest. Entre processos, cada classe só ocupa a parte da janela.
 */
export class RedisRateLimiter implements RateLimiter {
  private readonly store: LimiterStore;
  private readonly namespace: string;
  private readonly fallback: RateLimiter | undefined;
  private readonly clock: (() => number) | undefined;
  private readonly windowMarginMs: number;
  private readonly onOutage: ((error: unknown) => void) | undefined;
  private readonly waiters: Waiter[] = [];
  private readonly lastObserve = new Map<string, { fingerprint: string; at: number }>();
  /** Última ida sem vaga, por escopo. Ingest espera no mínimo 1 s antes da próxima. */
  private readonly lastIngestTrip = new Map<string, number>();
  /** Não consultar o Redis deste grupo (escopo + método + classe) antes deste instante. */
  private readonly notBefore = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;
  private pumping = false;
  private fallbackUntil = 0;
  private outageOpen = false;
  private outageStartedAt: number | undefined;

  constructor(options: RedisRateLimiterOptions) {
    this.store = options.store;
    this.namespace = options.namespace;
    this.fallback = options.fallback;
    this.clock = options.clock;
    this.windowMarginMs = options.windowMarginMs ?? WINDOW_MARGIN_MS;
    this.onOutage = options.onOutage;
  }

  acquire(request: SlotRequest): Promise<void> {
    if (this.usingFallback()) {
      return this.fallback!.acquire(request);
    }
    return new Promise<void>((grant, reject) => {
      const now = this.localNow();
      const deadline = request.maxWaitMs === undefined ? undefined : now + request.maxWaitMs;
      this.waiters.push({
        region: request.region,
        method: request.method,
        priority: request.priority,
        seq: this.seq++,
        deadline,
        startedAt: now,
        sawRedis: false,
        grant,
        reject,
      });
      queueMicrotask(() => {
        void this.pump();
      });
    });
  }

  async observeAppLimit(scope: LimitScope, windows: readonly RateWindow[]): Promise<void> {
    if (this.usingFallback()) {
      await this.fallback!.observeAppLimit(scope, windows);
      return;
    }
    if (!this.shouldObserve(`app:${scope}`, windows)) return;
    try {
      await this.run(["observe_app", this.clockArg(), encodeWindows(windows)], scope);
      this.markObserved(`app:${scope}`, windows);
      this.clearNotBefore(scope);
      this.noteSuccess();
      void this.pump();
    } catch (error) {
      this.noteOutage(error);
      if (this.fallback !== undefined) await this.fallback.observeAppLimit(scope, windows);
    }
  }

  async observeMethodLimit(
    scope: LimitScope,
    method: string,
    windows: readonly RateWindow[],
  ): Promise<void> {
    if (this.usingFallback()) {
      await this.fallback!.observeMethodLimit(scope, method, windows);
      return;
    }
    const key = `method:${scope}|${method}`;
    if (!this.shouldObserve(key, windows)) return;
    try {
      await this.run(["observe_method", this.clockArg(), method, encodeWindows(windows)], scope);
      this.markObserved(key, windows);
      this.clearNotBefore(scope, method);
      this.noteSuccess();
      void this.pump();
    } catch (error) {
      this.noteOutage(error);
      if (this.fallback !== undefined) {
        await this.fallback.observeMethodLimit(scope, method, windows);
      }
    }
  }

  async blockApp(scope: LimitScope, until: number): Promise<void> {
    const remain = Math.max(0, until - this.localNow());
    if (this.fallback !== undefined) await this.fallback.blockApp(scope, until);
    if (this.usingFallback()) return;
    try {
      await this.run(["block_app", this.clockArg(), String(remain)], scope);
      this.noteSuccess();
    } catch (error) {
      this.noteOutage(error);
    }
  }

  async blockMethod(scope: LimitScope, method: string, until: number): Promise<void> {
    const remain = Math.max(0, until - this.localNow());
    if (this.fallback !== undefined) await this.fallback.blockMethod(scope, method, until);
    if (this.usingFallback()) return;
    try {
      await this.run(["block_method", this.clockArg(), method, String(remain)], scope);
      this.noteSuccess();
    } catch (error) {
      this.noteOutage(error);
    }
  }

  private usingFallback(): boolean {
    return this.fallback !== undefined && this.localNow() < this.fallbackUntil;
  }

  private localNow(): number {
    return this.clock?.() ?? Date.now();
  }

  private clockArg(): string {
    return this.clock === undefined ? "" : String(this.clock());
  }

  private shouldObserve(key: string, windows: readonly RateWindow[]): boolean {
    const fingerprint = windowsFingerprint(windows);
    const previous = this.lastObserve.get(key);
    if (previous === undefined) return true;
    if (previous.fingerprint !== fingerprint) return true;
    return this.localNow() - previous.at >= OBSERVE_RESEND_MS;
  }

  private markObserved(key: string, windows: readonly RateWindow[]): void {
    this.lastObserve.set(key, { fingerprint: windowsFingerprint(windows), at: this.localNow() });
  }

  private async run(args: readonly string[], scope: string): Promise<unknown> {
    const key = limiterKey(this.namespace, scope);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.store.run(LIMITER_SCRIPT, [key], [...args, String(this.windowMarginMs)]),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Redis do limite não respondeu a tempo")),
            COMMAND_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private noteOutage(error: unknown): void {
    if (!this.outageOpen) {
      this.outageOpen = true;
      this.outageStartedAt = this.localNow();
      this.onOutage?.(error);
    }
    if (this.fallback !== undefined) {
      this.fallbackUntil = this.localNow() + FALLBACK_HOLD_MS;
    }
  }

  private noteSuccess(): void {
    this.outageOpen = false;
    this.outageStartedAt = undefined;
  }

  private clearNotBefore(scope: string, method?: string): void {
    const prefix = method === undefined ? `${scope}|` : `${scope}|${method}|`;
    for (const key of this.notBefore.keys()) {
      if (key.startsWith(prefix)) this.notBefore.delete(key);
    }
  }

  private groupReadyAt(scope: string, method: string, priority: Priority): number {
    const group = `${scope}|${method}|${priority}`;
    let ready = this.notBefore.get(group) ?? 0;
    if (priority === "ingest") {
      const last = this.lastIngestTrip.get(scope);
      if (last !== undefined) ready = Math.max(ready, last + INGEST_MIN_GAP_MS);
    }
    return ready;
  }

  private giveUpAt(waiter: Waiter): number {
    const outageAt = this.outageStartedAt ?? waiter.startedAt;
    return Math.max(outageAt, waiter.startedAt) + WORKER_GIVE_UP_MS;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      if (this.timer !== undefined) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }

      let wakeIn = Number.POSITIVE_INFINITY;

      while (this.waiters.length > 0) {
        this.waiters.sort(
          (a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.seq - b.seq,
        );

        const now = this.localNow();
        if (!this.usingFallback()) {
          for (const candidate of [...this.waiters]) {
            const scope = bucketScope(candidate.region, candidate.method);
            const readyAt = this.groupReadyAt(scope, candidate.method, candidate.priority);
            if (candidate.deadline !== undefined && readyAt > now && readyAt > candidate.deadline) {
              this.waiters.splice(this.waiters.indexOf(candidate), 1);
              candidate.reject(new RiotBusyError());
            }
          }
        }

        wakeIn = Number.POSITIVE_INFINITY;
        let waiter: Waiter | undefined;
        for (const candidate of this.waiters) {
          if (this.usingFallback()) {
            waiter = candidate;
            break;
          }
          const scope = bucketScope(candidate.region, candidate.method);
          const readyAt = this.groupReadyAt(scope, candidate.method, candidate.priority);
          if (readyAt > now) {
            wakeIn = Math.min(
              wakeIn,
              readyAt - now + Math.floor(Math.random() * (WAIT_JITTER_MS + 1)),
            );
            continue;
          }
          waiter = candidate;
          break;
        }
        if (waiter === undefined) break;

        if (this.usingFallback()) {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          void this.fallback!.acquire({
            region: waiter.region as SlotRequest["region"],
            method: waiter.method,
            priority: waiter.priority,
            ...(waiter.deadline === undefined
              ? {}
              : { maxWaitMs: Math.max(0, waiter.deadline - now) }),
          }).then(waiter.grant, waiter.reject);
          continue;
        }

        if (waiter.deadline !== undefined && waiter.deadline <= now && waiter.sawRedis) {
          this.waiters.splice(this.waiters.indexOf(waiter), 1);
          waiter.reject(new RiotBusyError());
          continue;
        }

        const scope = bucketScope(waiter.region, waiter.method);
        const batch = this.waiters.filter(
          (item) =>
            bucketScope(item.region, item.method) === scope &&
            item.method === waiter.method &&
            item.priority === waiter.priority,
        );

        let reply: { granted: number; waitMs: number };
        try {
          const raw = await this.run(
            [
              "acquire",
              this.clockArg(),
              waiter.method,
              String(PRIORITY_SHARE[waiter.priority]),
              String(batch.length),
            ],
            scope,
          );
          reply = parseAcquire(raw);
          this.noteSuccess();
        } catch (error) {
          this.noteOutage(error);
          if (this.fallback !== undefined) {
            continue;
          }
          const failedAt = this.localNow();
          for (const item of [...this.waiters]) {
            if (failedAt >= this.giveUpAt(item)) {
              this.waiters.splice(this.waiters.indexOf(item), 1);
              item.reject(new RiotBusyError());
            }
          }
          if (this.waiters.length === 0) return;
          this.arm(WORKER_RETRY_MS);
          return;
        }

        for (const item of batch) item.sawRedis = true;

        let granted = reply.granted;
        for (const item of batch) {
          if (granted <= 0) break;
          const index = this.waiters.findIndex((current) => current.seq === item.seq);
          if (index < 0) continue;
          const [ready] = this.waiters.splice(index, 1);
          ready?.grant();
          granted -= 1;
        }

        if (reply.granted >= batch.length) continue;

        const leftover = batch.filter((item) =>
          this.waiters.some((current) => current.seq === item.seq),
        );
        const after = this.localNow();
        const minWait =
          waiter.priority === "ingest" ? Math.max(reply.waitMs, INGEST_MIN_GAP_MS) : reply.waitMs;
        this.notBefore.set(`${scope}|${waiter.method}|${waiter.priority}`, after + minWait);
        if (waiter.priority === "ingest") this.lastIngestTrip.set(scope, after);
        const waitMs = minWait + Math.floor(Math.random() * (WAIT_JITTER_MS + 1));
        for (const current of leftover) {
          if (current.deadline !== undefined && after + minWait > current.deadline) {
            this.waiters.splice(this.waiters.indexOf(current), 1);
            current.reject(new RiotBusyError());
          }
        }
        wakeIn = Math.min(wakeIn, waitMs);
      }

      if (Number.isFinite(wakeIn)) this.arm(wakeIn);
    } finally {
      this.pumping = false;
      if (this.waiters.length > 0 && this.timer === undefined) {
        const now = this.localNow();
        let nextWake = Number.POSITIVE_INFINITY;
        let canRun = false;
        for (const item of this.waiters) {
          if (this.usingFallback()) {
            canRun = true;
            break;
          }
          const scope = bucketScope(item.region, item.method);
          const readyAt = this.groupReadyAt(scope, item.method, item.priority);
          if (readyAt <= now) {
            canRun = true;
            break;
          }
          nextWake = Math.min(nextWake, readyAt - now);
        }
        if (canRun) queueMicrotask(() => void this.pump());
        else if (Number.isFinite(nextWake)) this.arm(nextWake);
      }
    }
  }

  private arm(ms: number): void {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        void this.pump();
      },
      Math.max(0, ms),
    );
  }
}

function encodeWindows(windows: readonly RateWindow[]): string {
  return JSON.stringify(windows.map((window) => [window.limit, window.seconds]));
}

function windowsFingerprint(windows: readonly RateWindow[]): string {
  return windows.map((window) => `${window.limit}:${window.seconds}`).join(",");
}

function parseAcquire(raw: unknown): { granted: number; waitMs: number } {
  const text = typeof raw === "string" ? raw : JSON.stringify(raw);
  const parsed = JSON.parse(text) as { granted?: unknown; waitMs?: unknown };
  return {
    granted: Number(parsed.granted) || 0,
    waitMs: Number(parsed.waitMs) || 0,
  };
}

function bucketScope(region: string, method: string): string {
  if (isRegionId(region) && isKnownRiotMethod(method)) return limitScopeFor(region, method);
  return region;
}

/** Janelas padrão exportadas para o fallback conservador do site. */
export const FALLBACK_WINDOW_FACTOR = 0.3;
export { DEFAULT_WINDOWS };
