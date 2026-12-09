/**
 * Sobe o servidor falso da Riot e, em seguida, o Next já buildado.
 * O Playwright encerra este processo no fim da suíte.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const buildId = path.join(root, "apps/web/.next/BUILD_ID");
if (!existsSync(buildId)) {
  console.error("Falta o build do site. Rode `pnpm build` antes de `pnpm test:e2e`.");
  process.exit(1);
}

const riotPort = new URL(process.env.RIOT_API_BASE_URL ?? "http://127.0.0.1:4010").port || "4010";
const webPort = process.env.E2E_WEB_PORT ?? "3100";

const mock = spawn(process.execPath, ["e2e/riot-mock.mjs"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, RIOT_MOCK_PORT: riotPort },
});

const nextBin = path.join(root, "apps/web/node_modules/next/dist/bin/next");
const web = spawn(
  process.execPath,
  [nextBin, "start", "--hostname", "127.0.0.1", "--port", webPort],
  {
    cwd: path.join(root, "apps/web"),
    stdio: "inherit",
    env: process.env,
  },
);

function stop(code) {
  mock.kill();
  web.kill();
  process.exit(code);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => stop(0));
}
mock.on("exit", (code) => {
  if (code !== 0 && code !== null) stop(code);
});
web.on("exit", (code) => stop(code ?? 0));
