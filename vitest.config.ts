import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  // O tsconfig do web usa `jsx: preserve` para o Next. Sem isto, o Vitest deixa o JSX
  // intacto e a análise de import das páginas quebra.
  oxc: { jsx: { runtime: "automatic" } },
  resolve: {
    alias: {
      // Os testes das rotas importam os mesmos caminhos `@/` do app.
      "@": `${root}apps/web/src`,
    },
  },
  test: {
    environment: "node",
    include: ["packages/*/src/**/*.test.ts", "apps/*/src/**/*.test.ts"],
  },
});
