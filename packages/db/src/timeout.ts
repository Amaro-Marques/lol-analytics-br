import { sql } from "drizzle-orm";
import type { Database } from "./ingestion";

/** Teto de cada leitura do site. O worker segue sem limite: a agregação passa de 10 s. */
export const WEB_STATEMENT_TIMEOUT_MS = 8_000;

/**
 * Roda a leitura numa transação com `statement_timeout` local. O pooler de transação do
 * Supabase não guarda timeout de sessão; `set_config(..., true)` vale só até o fim da transação.
 */
export async function withStatementTimeout<T>(
  db: Database,
  ms: number,
  run: (tx: Database) => Promise<T>,
): Promise<T> {
  if (!Number.isInteger(ms) || ms <= 0) {
    throw new Error("statement timeout precisa ser um inteiro positivo em milissegundos");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('statement_timeout', ${String(ms)}, true)`);
    return run(tx);
  });
}
