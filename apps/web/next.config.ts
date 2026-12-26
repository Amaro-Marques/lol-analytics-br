import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import { assertE2eNotOnVercel } from "@lol/shared/env";
import { securityHeaders } from "./src/lib/security-headers";

// O .env fica na raiz do monorepo. Carrega aqui, no processo do Next, em vez de pela flag
// --env-file-if-exists do script: o Next repassa as flags do Node ao processo filho pelo
// NODE_OPTIONS, e o Node recusa essa flag ali.
const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));
if (existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

// Falha o build na Vercel se E2E=1 vazar para o deploy. A versão anterior continua no ar.
assertE2eNotOnVercel(process.env);

const nextConfig: NextConfig = {
  // Não gerar AGENTS.md no projeto: o arquivo não faz parte do código.
  agentRules: false,
  experimental: { agentUpgrade: false },
  reactStrictMode: true,
  poweredByHeader: false,
  // Pacotes do monorepo são publicados como fonte TypeScript (sem etapa de build).
  transpilePackages: ["@lol/db", "@lol/riot", "@lol/shared"],
  images: {
    // Ícones dos campeões vêm do Data Dragon.
    remotePatterns: [{ protocol: "https", hostname: "ddragon.leagueoflegends.com" }],
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders() }];
  },
};

export default nextConfig;
