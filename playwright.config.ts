import { defineConfig, devices } from "@playwright/test";

const databaseUrl =
  process.env.E2E_DATABASE_URL ?? "postgres://lol:lol@127.0.0.1:5432/lol_analytics_e2e";
const riotMockPort = "4010";
const riotBaseUrl = `http://127.0.0.1:${riotMockPort}`;
const webPort = process.env.E2E_WEB_PORT ?? "3100";
/** Só o que muda no celular. Os dois arquivos ficam fora do projeto de computador. */
const mobileSpecs = /mobile(-layout)?\.spec\.ts$/;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 20_000 },
  globalSetup: "./e2e/global-setup.ts",
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", testIgnore: mobileSpecs, use: { ...devices["Desktop Chrome"] } },
    {
      name: "celular",
      testMatch: mobileSpecs,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        // Liga o `<meta name="viewport">`, como no navegador do telefone.
        isMobile: true,
      },
    },
  ],
  webServer: {
    command: "node e2e/start-web.mjs",
    url: `http://127.0.0.1:${webPort}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      RIOT_API_KEY: "RGAPI-e2e",
      RIOT_API_BASE_URL: riotBaseUrl,
      RIOT_MOCK_PORT: riotMockPort,
      E2E: "1",
      DATABASE_URL: databaseUrl,
      E2E_DATABASE_URL: databaseUrl,
      REDIS_URL: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
      INGEST_REGIONS: "br1",
      INGEST_MIN_TIER: "DIAMOND",
      LIVE_GAME_ENABLED: "true",
      LIVE_GAME_STATS_ENABLED: "true",
      E2E_WEB_PORT: webPort,
    },
  },
});
