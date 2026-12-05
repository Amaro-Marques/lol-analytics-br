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
  const sql = postgres(url, { prepare: false, max: maxConnections });
  return {
    db: drizzle(sql, { schema }),
    close: () => sql.end({ timeout: 5 }),
  };
}
