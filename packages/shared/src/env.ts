import { z } from "zod";

import { ENABLED_REGION_IDS } from "./regions";
import { TIERS } from "./tiers";

/**
 * Schema das variáveis de ambiente do servidor (web e worker).
 * Segredos (RIOT_API_KEY) só podem ser lidos em código de servidor.
 */

// "br1, KR ,br1" -> ["br1", "kr"]: normaliza, remove vazios e duplicados.
const regionListSchema = z
  .string()
  .default("br1")
  .transform((value) => [
    ...new Set(
      value
        .split(",")
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean),
    ),
  ])
  .pipe(
    z
      .array(z.enum(ENABLED_REGION_IDS, { error: "Região desconhecida em INGEST_REGIONS" }))
      .min(1, "INGEST_REGIONS precisa de ao menos uma região"),
  );

const trimToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** URL com um dos protocolos dados. A mensagem cita o nome da variável, nunca o valor. */
function urlWithProtocol(name: string, protocols: readonly string[]) {
  const listed = protocols.map((protocol) => protocol.replace(/:$/, "")).join(" ou ");
  return z.url({ error: `${name} precisa ser uma URL válida` }).refine(
    (value) => {
      try {
        return protocols.includes(new URL(value).protocol);
      } catch {
        return false;
      }
    },
    { error: `${name} precisa usar ${listed}` },
  );
}

const RIOT_HOST_SUFFIX = ".api.riotgames.com";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    RIOT_API_KEY: z
      .string({ error: "RIOT_API_KEY é obrigatória" })
      .min(1, "RIOT_API_KEY é obrigatória"),
    DATABASE_URL: urlWithProtocol("DATABASE_URL", ["postgres:", "postgresql:"]),
    REDIS_URL: urlWithProtocol("REDIS_URL", ["redis:", "rediss:"]),
    /**
     * Redis do limite da Riot no worker. Ausente: usa REDIS_URL. O site não lê esta variável:
     * o limite do site vai no mesmo REDIS_URL do cache.
     */
    RIOT_LIMIT_REDIS_URL: z.preprocess(
      trimToUndefined,
      urlWithProtocol("RIOT_LIMIT_REDIS_URL", ["redis:", "rediss:"]).optional(),
    ),
    INGEST_REGIONS: regionListSchema,
    INGEST_MIN_TIER: z
      .enum(TIERS, { error: "INGEST_MIN_TIER precisa ser um elo de IRON a CHALLENGER" })
      .default("DIAMOND"),
    /** Só "1" liga host local em RIOT_API_BASE_URL. Não usar NODE_ENV: `next start` é production. */
    E2E: z.preprocess(trimToUndefined, z.literal("1", { error: "E2E só pode ser 1" }).optional()),
    /**
     * Host opcional no lugar de api.riotgames.com. Vazio some. Aceita https de
     * `*.api.riotgames.com` (porta 443) ou, com E2E=1, http(s) em 127.0.0.1, localhost ou [::1].
     */
    RIOT_API_BASE_URL: z.preprocess(
      trimToUndefined,
      z.url({ error: "RIOT_API_BASE_URL precisa ser uma URL válida" }).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.RIOT_API_BASE_URL !== undefined) {
      assertRiotBaseUrl(data.RIOT_API_BASE_URL, data.E2E === "1", ctx);
    }
  });

function assertRiotBaseUrl(value: string, e2e: boolean, ctx: z.RefinementCtx): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    ctx.addIssue({
      code: "custom",
      path: ["RIOT_API_BASE_URL"],
      message: "RIOT_API_BASE_URL precisa ser uma URL válida",
    });
    return;
  }
  const fail = (message: string) => {
    ctx.addIssue({ code: "custom", path: ["RIOT_API_BASE_URL"], message });
  };

  if (url.username !== "" || url.password !== "") {
    fail("RIOT_API_BASE_URL não pode trazer usuário ou senha");
    return;
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    fail("RIOT_API_BASE_URL precisa ser só a origem, sem caminho, consulta ou fragmento");
    return;
  }
  if (url.hostname.endsWith(".")) {
    fail("RIOT_API_BASE_URL não aceita ponto no fim do host");
    return;
  }

  if (LOCAL_HOSTS.has(url.hostname)) {
    if (!e2e) {
      fail("RIOT_API_BASE_URL local só vale com E2E=1");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      fail("RIOT_API_BASE_URL local precisa ser http ou https");
    }
    return;
  }

  if (url.protocol !== "https:") {
    fail("RIOT_API_BASE_URL da Riot precisa ser https");
    return;
  }
  if (url.port !== "" && url.port !== "443") {
    fail("RIOT_API_BASE_URL da Riot não aceita outra porta que não a 443");
    return;
  }
  if (!url.hostname.endsWith(RIOT_HOST_SUFFIX)) {
    fail("RIOT_API_BASE_URL precisa ser um subdomínio de api.riotgames.com");
  }
}

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * E2E=1 não vale na Vercel. A mensagem cita só os nomes das variáveis.
 * Não usa NODE_ENV: o e2e do CI sobe com `next start`, que é production.
 */
export function assertE2eNotOnVercel(source: Readonly<Record<string, string | undefined>>): void {
  if (source.E2E?.trim() === "1" && source.VERCEL?.trim() === "1") {
    throw new Error("E2E e VERCEL não podem estar ligados juntos");
  }
}

/**
 * Valida o ambiente no boot. Lança erro com a lista de problemas, para falhar cedo
 * em vez de quebrar numa requisição qualquer.
 */
export function parseServerEnv(source: Readonly<Record<string, string | undefined>>): ServerEnv {
  assertE2eNotOnVercel(source);
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const detalhes = result.error.issues
      .map((issue) => `  - ${issue.path.map(String).join(".") || "(raiz)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Variáveis de ambiente inválidas:\n${detalhes}`);
  }
  if (result.data.NODE_ENV === "production" && result.data.E2E === "1") {
    console.warn(
      "E2E=1 está ligado com NODE_ENV=production. Neste processo a RIOT_API_BASE_URL pode apontar para a máquina local. Não use E2E=1 em produção.",
    );
  }
  return result.data;
}
