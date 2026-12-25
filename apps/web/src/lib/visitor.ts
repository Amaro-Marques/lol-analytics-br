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
    // Sem o IP o teto não vale nesta busca. O aviso não leva endereço.
    console.warn("Falha ao ler o IP do visitante; o teto por visitante fica desligado nesta busca");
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

/**
 * IPv6 entra pelo /64. IPv4 fica o endereço inteiro. IPv4 embutido (`::ffff:a.b.c.d` ou a
 * forma hexadecimal) conta como o IPv4. Inválido vira null.
 */
export function normalizeVisitorIp(value: string): string | null {
  const trimmed = stripBrackets(value.trim());
  const version = isIP(trimmed);
  if (version === 4) return trimmed;
  if (version !== 6) return null;
  const parts = expandIpv6(trimmed);
  if (parts === null) return null;
  const mapped = mappedIpv4(parts);
  if (mapped !== null) return mapped;
  return `${parts.slice(0, 4).join(":")}::/64`;
}

function stripBrackets(value: string): string {
  return value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
}

function expandIpv6(ip: string): string[] | null {
  const [head, tail] = ip.split("::");
  if (ip.split("::").length > 2) return null;
  const left = splitHextets(head ?? "");
  const right = tail === undefined ? null : splitHextets(tail);
  if (left === null || (tail !== undefined && right === null)) return null;
  if (tail === undefined) {
    if (left.length !== 8) return null;
    return left.map(normalizeHextet);
  }
  const rightParts = right ?? [];
  const fill = 8 - left.length - rightParts.length;
  if (fill < 0) return null;
  return [...left, ...Array.from({ length: fill }, () => "0"), ...rightParts].map(normalizeHextet);
}

/** A cauda pontuada de um IPv6 (`::ffff:203.0.113.1`) vale dois hextetos. */
function splitHextets(part: string): string[] | null {
  if (part === "") return [];
  const raw = part.split(":");
  const last = raw.at(-1);
  if (last === undefined || !last.includes(".")) return raw;
  const dotted = ipv4Hextets(last);
  if (dotted === null) return null;
  return [...raw.slice(0, -1), ...dotted];
}

function ipv4Hextets(value: string): [string, string] | null {
  if (isIP(value) !== 4) return null;
  const [a, b, c, d] = value.split(".").map(Number);
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
  return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
}

/** `::ffff:a.b.c.d` e `::ffff:xxxx:xxxx` são o IPv4, não um /64 compartilhado. */
function mappedIpv4(parts: readonly string[]): string | null {
  if (parts.length !== 8) return null;
  if (parts.slice(0, 5).some((part) => part !== "0")) return null;
  if (parts[5] !== "ffff") return null;
  const high = Number.parseInt(parts[6] ?? "", 16);
  const low = Number.parseInt(parts[7] ?? "", 16);
  if (!Number.isFinite(high) || !Number.isFinite(low)) return null;
  return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
}

function normalizeHextet(part: string): string {
  return part.replace(/^0+(?=[0-9a-fA-F])/u, "").toLowerCase() || "0";
}
