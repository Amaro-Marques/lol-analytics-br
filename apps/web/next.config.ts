import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Pacotes do monorepo são publicados como fonte TypeScript (sem etapa de build).
  transpilePackages: ["@lol/shared"],
};

export default nextConfig;
