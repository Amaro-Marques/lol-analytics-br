/**
 * Cria o banco `lol_analytics_e2e` (sem mexer no banco de desenvolvimento),
 * aplica as migrations e grava um patch só para a tier list.
 */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const require = createRequire(path.join(root, "packages/db/package.json"));
const postgresModule = require("postgres");
const postgres = postgresModule.default ?? postgresModule;

const databaseUrl =
  process.env.E2E_DATABASE_URL ?? "postgres://lol:lol@127.0.0.1:5432/lol_analytics_e2e";
const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "");
if (!/^[a-z0-9_]+$/.test(databaseName)) {
  throw new Error(`Nome de banco inesperado: ${databaseName}`);
}

const adminUrl = new URL(databaseUrl);
adminUrl.pathname = "/lol_analytics";

const admin = postgres(adminUrl.toString(), { max: 1 });
const existing = await admin`select 1 from pg_database where datname = ${databaseName}`;
if (existing.length === 0) {
  await admin.unsafe(`create database ${databaseName}`);
}
await admin.end({ timeout: 5 });

const migrated = spawnSync(process.execPath, ["packages/db/scripts/migrate.mjs"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: databaseUrl },
});
if (migrated.status !== 0) process.exit(migrated.status ?? 1);

const sql = postgres(databaseUrl, { max: 1 });
await sql`delete from champion_role_stats where region = 'br1'`;
await sql`
  insert into champion_role_stats (
    region, patch, role, champion_id, games, wins, win_rate, pick_rate, wilson_lower
  ) values (
    'br1', '16.99', 'MIDDLE', 103, 400, 220, 0.5500, 0.2500, 0.5100
  )
`;
// As outras posições, com poucos jogos, só para as abas de posição existirem em tela estreita.
for (const role of ["TOP", "JUNGLE", "BOTTOM", "UTILITY"]) {
  await sql`
    insert into champion_role_stats (
      region, patch, role, champion_id, games, wins, win_rate, pick_rate, wilson_lower
    ) values (
      'br1', '16.99', ${role}, 103, 40, 20, 0.5000, 0.0200, 0.3500
    )
  `;
}
// Um campeão com partidas numa posição só, abaixo da amostra: serve para a rota sem dados e não
// muda os destaques da home.
await sql`
  insert into champion_role_stats (
    region, patch, role, champion_id, games, wins, win_rate, pick_rate, wilson_lower
  ) values (
    'br1', '16.99', 'UTILITY', 267, 5, 3, 0.6000, 0.0010, null
  )
`;
await sql.end({ timeout: 5 });
console.log("Banco de E2E semeado: patch 16.99, campeão 103 no meio, 400 jogos.");
