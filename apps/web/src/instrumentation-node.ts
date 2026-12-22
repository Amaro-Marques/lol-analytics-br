import { parseServerEnv } from "@lol/shared/env";

/**
 * Valida o ambiente no processo Node. Se `parseServerEnv` lançar, registra a
 * mensagem (só nome e motivo, sem o valor das variáveis) e encerra com código 1.
 * O `next start` só registra a exceção de `register()` e o processo seguiria vivo.
 */
export function validateEnvOrExit(): void {
  try {
    parseServerEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
