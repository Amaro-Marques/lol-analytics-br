import { defineConfig } from "vitest/config";

const allTests = ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"];

/**
 * Arquivos `*.db.test.ts` sobem um Postgres em memória (PGlite) e aplicam as
 * migrations dentro do teste. Com a suíte inteira em paralelo, isso passa do
 * timeout padrão de 5s. O teto maior fica só neles; o restante continua em 5s.
 * Um teste novo com banco entra aqui pelo nome, sem lista manual.
 */
const pgliteTests = ["packages/*/src/**/*.db.test.ts", "apps/*/src/**/*.db.test.ts"];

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
