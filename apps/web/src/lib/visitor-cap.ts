import { evalVisitorScript } from "./redis";
import { currentVisitor } from "./visitor";
import { VISITOR_CAPS, VISITOR_WINDOW_MS, type VisitorAction } from "./visitor-limits";

/**
 * INCR e validade no mesmo script. Tentativa recusada não incrementa e não estende o prazo:
 * a chave nunca fica sem TTL, e quem estourou espera o restante da janela.
 */
export const VISITOR_CAP_SCRIPT = `
local current = tonumber(redis.call("GET", KEYS[1]) or "0")
local limit = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
if current >= limit then
  local ttl = redis.call("PTTL", KEYS[1])
  if ttl < 0 then ttl = window end
  return {0, ttl}
end
local n = redis.call("INCR", KEYS[1])
if n == 1 then
  redis.call("PEXPIRE", KEYS[1], window)
end
return {1, redis.call("PTTL", KEYS[1])}
`;

export class VisitorLimitError extends Error {
  readonly retryAfterMs: number;

  constructor(retryAfterMs: number) {
    super("Muitas buscas em pouco tempo");
    this.name = "VisitorLimitError";
    this.retryAfterMs = Math.max(0, retryAfterMs);
  }
}

export function visitorCapKey(action: VisitorAction, visitor: string): string {
  return `visitor-cap:v1:${action}:${visitor}`;
}

/**
 * Conta uma consulta fora do cache. Sem visitante, ou com o Redis fora, não há teto por
 * visitante: vale o limiter conservador da Riot. Recusa com VisitorLimitError.
 */
export async function countVisitor(action: VisitorAction, visitor?: string | null): Promise<void> {
  const id = visitor === undefined ? await currentVisitor() : visitor;
  if (id === null) return;

  const result = await evalVisitorScript(
    VISITOR_CAP_SCRIPT,
    [visitorCapKey(action, id)],
    [String(VISITOR_CAPS[action]), String(VISITOR_WINDOW_MS)],
  );
  if (result === null) return;

  const allowed = Number(result[0]);
  const retryAfterMs = Number(result[1]);
  if (allowed !== 1) throw new VisitorLimitError(retryAfterMs);
}

/** Minutos de espera, no mínimo 1, para o texto da página. */
export function visitorWaitMinutes(retryAfterMs: number): number {
  return Math.max(1, Math.ceil(retryAfterMs / 60_000));
}
