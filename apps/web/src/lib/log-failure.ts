import { VisitorLimitError } from "./visitor-cap";

/**
 * Registra a falha de uma consulta. A recusa pelo teto por visitante é esperada: vira um aviso
 * curto, sem pilha e sem dado do visitante. O resto continua como erro.
 */
export function logFailure(
  message: string,
  region: string | null,
  error: unknown,
  details: Readonly<Record<string, unknown>>,
): void {
  if (error instanceof VisitorLimitError) {
    console.warn("Consulta recusada pelo teto por visitante", { region });
    return;
  }
  console.error(message, { region, ...details });
}
