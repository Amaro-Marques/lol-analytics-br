// Aplica as migrations de packages/db/migrations no banco de DATABASE_URL.
// Usa o mesmo driver do runtime (postgres-js com prepare: false), que é o exigido pelo pooler de
// transação do Supabase (docs/DECISIONS.md, 017).
import console from "node:console";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL não definida. Crie o .env na raiz (ver .env.example).");
  process.exit(1);
}

const sql = postgres(url, { prepare: false, max: 1 });
try {
  await migrate(drizzle(sql), {
    migrationsFolder: fileURLToPath(new URL("../migrations", import.meta.url)),
  });
  console.log("Migrations aplicadas.");
} finally {
  await sql.end({ timeout: 5 });
}
