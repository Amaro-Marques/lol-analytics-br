import { createHmac } from "node:crypto";
import { isIP } from "node:net";

const VISITOR_PREFIX = "visitor:v1:";

/**
 * Identidade do visitante para o teto. Só o HMAC sai daqui: o IP não vai para log nem para chave
 * do Redis. Sem `VERCEL=1` nem `E2E=1`, devolve null e o teto por visitante não vale.
 *
 * Nunca lê `x-forwarded-for` puro.
 */
export async function currentVisitor(): Promise<string | null> {
  const ip = await visitorIp();
  if (ip === null) return null;
  const apiKey = process.env.RIOT_API_KEY;
  if (!apiKey) return null;
  return visitorId(ip, apiKey);
}

/** HMAC-SHA256 do IP, 16 hex. A mensagem leva o prefixo `visitor:v1:`. */
export function visitorId(ip: string, apiKey: string): string {
  return createHmac("sha256", apiKey).update(`${VISITOR_PREFIX}${ip}`).digest("hex").slice(0, 16);
}

/** IP agrupado, ou null se o cabeçalho não vale ou o endereço é inválido. */
export function visitorIpFromHeaders(
  header: (name: string) => string | null,
  env: { readonly VERCEL?: string; readonly E2E?: string } = {
    VERCEL: process.env.VERCEL,
    E2E: process.env.E2E,
  },
): string | null {
  const raw = rawVisitorAddress(header, env);
  if (raw === null) return null;
  return normalizeVisitorIp(raw);
}

async function visitorIp(): Promise<string | null> {
  // Sem VERCEL nem E2E o teto não vale: nem lê cabeçalho.
  if (process.env.VERCEL !== "1" && process.env.E2E !== "1") return null;
  try {
    const { headers } = await import("next/headers");
    const list = await headers();
    return visitorIpFromHeaders((name) => list.get(name));
  } catch {
    return null;
  }
}

function rawVisitorAddress(
  header: (name: string) => string | null,
  env: { readonly VERCEL?: string; readonly E2E?: string },
): string | null {
  if (env.VERCEL === "1") {
    return firstAddress(header("x-vercel-forwarded-for")) ?? firstAddress(header("x-real-ip"));
  }
  if (env.E2E === "1") return firstAddress(header("x-e2e-visitor"));
  return null;
}

function firstAddress(value: string | null): string | null {
  if (value === null) return null;
  const first = value.split(",")[0]?.trim() ?? "";
  return first === "" ? null : first;
}

/** IPv6 entra pelo /64. IPv4 fica o endereço inteiro. Inválido vira null. */
export function normalizeVisitorIp(value: string): string | null {
  const trimmed = stripBrackets(value.trim());
  const version = isIP(trimmed);
  if (version === 4) return trimmed;
  if (version !== 6) return null;
  return ipv6Prefix64(trimmed);
}

function stripBrackets(value: string): string {
  return value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
}

function ipv6Prefix64(ip: string): string | null {
  const parts = expandIpv6(ip);
  if (parts === null) return null;
  return `${parts.slice(0, 4).join(":")}::/64`;
}

function expandIpv6(ip: string): string[] | null {
  const [head, tail] = ip.split("::");
  if (ip.split("::").length > 2) return null;
  const left = head === "" || head === undefined ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  if (tail === undefined) {
    if (left.length !== 8) return null;
    return left.map(normalizeHextet);
  }
  const fill = 8 - left.length - right.length;
  if (fill < 0) return null;
  return [...left, ...Array.from({ length: fill }, () => "0"), ...right].map(normalizeHextet);
}

function normalizeHextet(part: string): string {
  return part.replace(/^0+(?=[0-9a-fA-F])/u, "").toLowerCase() || "0";
}
