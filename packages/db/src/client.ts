import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Database } from "./ingestion";
import * as schema from "./schema";

export interface DbConnection {
  readonly db: Database;
  close(): Promise<void>;
}

/**
 * Conexão de runtime. `prepare: false` é obrigatório no pooler de transação do Supabase, que não
 * mantém prepared statements entre conexões. Ver docs/DECISIONS.md (014).
 */
export function createDb(url: string, maxConnections = 5): DbConnection {
  const sql = postgres(url, {
    prepare: false,
    max: maxConnections,
    // Falha em 10 s se o banco não aceitar a conexão, em vez de pendurar a página.
    // A consulta em si não tem limite: a agregação de um patch passa de 10 s.
    connect_timeout: 10,
    // Devolve conexão ociosa ao pooler do Supabase. Uma consulta em andamento não é ociosa.
    idle_timeout: 20,
  });
  return {
    db: drizzle(sql, { schema }),
    close: () => sql.end({ timeout: 5 }),
  };
}
