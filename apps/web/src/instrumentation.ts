/**
 * Executado uma vez quando o servidor Next sobe. No runtime Node, valida as
 * variáveis de ambiente e encerra o processo se estiverem inválidas, para a
 * falha ficar visível (por exemplo INGEST_REGIONS inválida ou RIOT_API_KEY ausente).
 * O arquivo com `process.exit` fica separado para não entrar no bundle edge.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    return;
  }

  const { validateEnvOrExit } = await import("./instrumentation-node");
  validateEnvOrExit();
}
