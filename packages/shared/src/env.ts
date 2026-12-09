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

export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  RIOT_API_KEY: z
    .string({ error: "RIOT_API_KEY é obrigatória" })
    .min(1, "RIOT_API_KEY é obrigatória"),
  DATABASE_URL: z.url({ error: "DATABASE_URL precisa ser uma URL válida" }),
  REDIS_URL: z.url({ error: "REDIS_URL precisa ser uma URL válida" }),
  INGEST_REGIONS: regionListSchema,
  INGEST_MIN_TIER: z
    .enum(TIERS, { error: "INGEST_MIN_TIER precisa ser um elo de IRON a CHALLENGER" })
    .default("DIAMOND"),
  // Vazio some. Preenchido, o site chama este host em vez da API real (só testes).
  RIOT_API_BASE_URL: z.preprocess(
    (value) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined),
    z.url({ error: "RIOT_API_BASE_URL precisa ser uma URL válida" }).optional(),
  ),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

/**
 * Valida o ambiente no boot. Lança erro com a lista de problemas, para falhar cedo
 * em vez de quebrar numa requisição qualquer.
 */
export function parseServerEnv(source: Readonly<Record<string, string | undefined>>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (!result.success) {
    const detalhes = result.error.issues
      .map((issue) => `  - ${issue.path.map(String).join(".") || "(raiz)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Variáveis de ambiente inválidas:\n${detalhes}`);
  }
  return result.data;
}
