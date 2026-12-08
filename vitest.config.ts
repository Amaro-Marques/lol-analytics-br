import { defineConfig } from "vitest/config";

const allTests = ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"];

/**
 * Estes arquivos sobem um Postgres em memória (PGlite) e aplicam as migrations
 * dentro do teste. Com a suíte inteira em paralelo, isso passa do timeout padrão
 * de 5s. O teto maior fica só neles; o restante continua em 5s.
 */
const pgliteTests = [
  "packages/db/src/aggregation.test.ts",
  "packages/db/src/ingestion.test.ts",
  "apps/worker/src/ingestion/handlers.test.ts",
];

export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "node",
          include: allTests,
          exclude: pgliteTests,
        },
      },
      {
        extends: true,
        test: {
          name: "pglite",
          environment: "node",
          include: pgliteTests,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
