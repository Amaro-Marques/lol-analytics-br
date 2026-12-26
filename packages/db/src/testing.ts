import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import type { Database } from "./ingestion";
import * as schema from "./schema";

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/**
 * Banco em memória com as migrações reais aplicadas. Só para testes: o PGlite roda no processo,
 * sem Docker.
 */
export async function createTestDatabase(): Promise<Database> {
  const client = new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db;
}

/** Igual ao banco de teste, e registra cada consulta depois das migrations. */
export async function createTestDatabaseWithQueries(): Promise<{
  db: Database;
  queries: string[];
}> {
  const client = new PGlite();
  const queries: string[] = [];
  const db = drizzle(client, {
    schema,
    logger: {
      logQuery(query: string) {
        queries.push(query);
      },
    },
  });
  await migrate(db, { migrationsFolder });
  queries.length = 0;
  return { db, queries };
}
