import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

describe("securityHeaders", () => {
  it("produção não leva a barra da Vercel nem unsafe-eval", () => {
    const csp = contentSecurityPolicy({ nodeEnv: "production", vercelEnv: "production" });
    expect(csp).not.toContain("vercel.live");
    expect(csp).not.toContain("pusher");
    expect(csp).not.toContain("assets.vercel.com");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toContain("font-src 'self'");
    expect(csp).not.toContain("upgrade-insecure-requests");
  });

  it("preview leva os endereços da barra, inclusive assets.vercel.com em font-src", () => {
    const csp = contentSecurityPolicy({ nodeEnv: "production", vercelEnv: "preview" });
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://vercel.live");
    expect(csp).toContain("style-src 'self' 'unsafe-inline' https://vercel.live");
    expect(csp).toContain("img-src 'self' data: blob: https://vercel.live https://vercel.com");
    expect(csp).toContain("font-src 'self' https://vercel.live https://assets.vercel.com");
    expect(csp).toContain("connect-src 'self' https://vercel.live wss://ws-us3.pusher.com");
    expect(csp).toContain("frame-src 'self' https://vercel.live");
    expect(csp).not.toContain("'unsafe-eval'");
  });

  it("desenvolvimento acrescenta unsafe-eval e não abre a barra", () => {
    const csp = contentSecurityPolicy({ nodeEnv: "development", vercelEnv: undefined });
    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain("vercel.live");
    expect(csp).toContain("font-src 'self'");
  });

  it("os cinco cabeçalhos saem juntos e a CSP fica só em Report-Only", () => {
    const headers = securityHeaders({ nodeEnv: "production", vercelEnv: undefined });
    expect(headers.map((header) => header.key)).toEqual([
      "X-Content-Type-Options",
      "X-Frame-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Content-Security-Policy-Report-Only",
    ]);
    expect(headers.find((header) => header.key === "X-Content-Type-Options")?.value).toBe(
      "nosniff",
    );
    expect(headers.find((header) => header.key === "X-Frame-Options")?.value).toBe("DENY");
    expect(headers.find((header) => header.key === "Referrer-Policy")?.value).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(headers.find((header) => header.key === "Permissions-Policy")?.value).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(headers.some((header) => header.key === "Content-Security-Policy")).toBe(false);
    expect(headers.some((header) => header.key === "Strict-Transport-Security")).toBe(false);
  });
});
