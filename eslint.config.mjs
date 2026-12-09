// @ts-check
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "**/.next/**",
    "**/dist/**",
    "**/coverage/**",
    // Skills vendorizadas: conteúdo de terceiros, não é código do projeto.
    ".agents/**",
    ".claude/**",
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Regras de Next.js/React apenas no app web.
    files: ["apps/web/**/*.{ts,tsx,js,jsx,mjs}"],
    extends: [...nextCoreWebVitals, ...nextTypescript],
    settings: {
      // O plugin do Next procura `pages/` a partir da raiz do monorepo sem isto.
      next: { rootDir: "apps/web" },
    },
  },
  {
    files: ["e2e/**/*.{ts,mjs}", "playwright.config.ts"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        URL: "readonly",
      },
    },
  },
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
    },
  },
  prettier,
]);
