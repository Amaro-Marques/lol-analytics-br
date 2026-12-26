export type SecurityHeaderEnv = {
  readonly nodeEnv: string | undefined;
  readonly vercelEnv: string | undefined;
};

export type SecurityHeader = {
  readonly key: string;
  readonly value: string;
};

const TOOLBAR_SCRIPT = "https://vercel.live";
const TOOLBAR_CONNECT = ["https://vercel.live", "wss://ws-us3.pusher.com"] as const;
const TOOLBAR_IMG = ["https://vercel.live", "https://vercel.com"] as const;
const TOOLBAR_FONT = ["https://vercel.live", "https://assets.vercel.com"] as const;
const TOOLBAR_FRAME = "https://vercel.live";

function directive(name: string, sources: readonly string[]): string {
  return `${name} ${sources.join(" ")}`;
}

/** CSP em modo de aviso. Sem nonce, sem endpoint de relatório e sem upgrade-insecure-requests. */
export function contentSecurityPolicy(env: SecurityHeaderEnv): string {
  const preview = env.vercelEnv === "preview";
  const scriptSrc = ["'self'", "'unsafe-inline'"];
  if (env.nodeEnv === "development") scriptSrc.push("'unsafe-eval'");
  if (preview) scriptSrc.push(TOOLBAR_SCRIPT);

  const styleSrc = ["'self'", "'unsafe-inline'"];
  if (preview) styleSrc.push(TOOLBAR_SCRIPT);

  const imgSrc = ["'self'", "data:", "blob:"];
  if (preview) imgSrc.push(...TOOLBAR_IMG);

  const fontSrc = ["'self'"];
  if (preview) fontSrc.push(...TOOLBAR_FONT);

  const connectSrc = ["'self'"];
  if (preview) connectSrc.push(...TOOLBAR_CONNECT);

  const parts = [
    "default-src 'self'",
    directive("script-src", scriptSrc),
    directive("style-src", styleSrc),
    directive("img-src", imgSrc),
    directive("font-src", fontSrc),
    directive("connect-src", connectSrc),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ];
  if (preview) parts.push(directive("frame-src", ["'self'", TOOLBAR_FRAME]));
  return parts.join("; ");
}

export function securityHeaders(
  env: SecurityHeaderEnv = {
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
  },
): SecurityHeader[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    { key: "Content-Security-Policy-Report-Only", value: contentSecurityPolicy(env) },
  ];
}
