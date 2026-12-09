import { execFileSync } from "node:child_process";

const databaseUrl =
  process.env.E2E_DATABASE_URL ?? "postgres://lol:lol@127.0.0.1:5432/lol_analytics_e2e";

/** Migrations e a linha do patch 16.99, antes de o Next subir. */
export default function globalSetup(): void {
  execFileSync(process.execPath, ["e2e/seed.mjs"], {
    stdio: "inherit",
    env: { ...process.env, E2E_DATABASE_URL: databaseUrl },
  });
}
