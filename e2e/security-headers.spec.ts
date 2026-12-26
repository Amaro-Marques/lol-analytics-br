import { expect, test, type Page } from "@playwright/test";

const pages = [
  { path: "/", heading: /./ },
  { path: "/meta", heading: "Tier list" },
  { path: "/meta/103/mid", heading: /Ahri|Campeão 103/ },
  { path: "/invocador/br1/E2E/BR1", heading: /E2E/ },
  { path: "/nao-existe", heading: "Página não encontrada" },
] as const;

const violationPages = [...pages.map((page) => page.path), "/busca", "/ao-vivo"] as const;

const expectedHeaders = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
} as const;

async function collectViolations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const store = window as Window & { __cspViolations?: string[] };
    store.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      store.__cspViolations?.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
}

test("os cinco cabeçalhos de segurança saem na home, no meta, no campeão, no perfil e na 404", async ({
  page,
}) => {
  for (const target of pages) {
    const response = await page.goto(target.path);
    expect(response, target.path).not.toBeNull();
    if (target.path === "/nao-existe") expect(response?.status()).toBe(404);
    else expect(response?.ok(), target.path).toBeTruthy();

    const headers = response?.headers() ?? {};
    for (const [name, value] of Object.entries(expectedHeaders)) {
      expect(headers[name], `${target.path} ${name}`).toBe(value);
    }
    const csp = headers["content-security-policy-report-only"] ?? "";
    expect(csp, target.path).toContain("default-src 'self'");
    expect(csp, target.path).toContain("font-src 'self'");
    expect(csp, target.path).not.toContain("vercel.live");
    expect(csp, target.path).not.toContain("unsafe-eval");
    expect(headers["content-security-policy"], target.path).toBeUndefined();
    await expect(
      page.getByRole("heading", { level: 1, name: target.heading }).first(),
    ).toBeVisible();
  }
});

test("as páginas principais não disparam securitypolicyviolation", async ({ page }) => {
  await collectViolations(page);
  for (const path of violationPages) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const violations = await page.evaluate(() => {
      const store = window as Window & { __cspViolations?: string[] };
      return store.__cspViolations ?? [];
    });
    expect(violations, path).toEqual([]);
  }
});
