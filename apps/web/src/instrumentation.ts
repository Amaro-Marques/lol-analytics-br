/**
 * Executado uma vez quando o servidor Next sobe. Valida as variáveis de ambiente
 * para falhar cedo, por exemplo com RIOT_API_KEY ausente.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { parseServerEnv } = await import("@lol/shared/env");
  parseServerEnv(process.env);
}
