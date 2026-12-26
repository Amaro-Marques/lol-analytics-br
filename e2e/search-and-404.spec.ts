import { expect, test } from "@playwright/test";

test("campeão que não existe responde 404 de verdade", async ({ page }) => {
  const missing = await page.goto("/meta/naoexiste");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();

  // Campeão que existe, mesmo sem dados no patch, continua como estava.
  const found = await page.goto("/meta/garen");
  expect(found?.status()).toBe(200);
});

test("um envio da busca conta uma visita só no teto", async ({ browser }) => {
  // Visitante e nomes novos a cada execução: o teto e as contas ausentes ficam no Redis.
  const visitor = `198.51.100.${1 + Math.floor(Math.random() * 250)}`;
  const suffix = Date.now().toString(36).slice(-6);
  const context = await browser.newContext({ extraHTTPHeaders: { "x-e2e-visitor": visitor } });
  const page = await context.newPage();
  const missing = (name: string) =>
    page.getByRole("heading", { level: 1, name: new RegExp(`Não encontramos ${name}#BR1`) });
  try {
    await page.goto("/");
    await page.locator("#busca-topo-riot-id").fill(`Um${suffix}#BR1`);
    await page.locator("#busca-topo-riot-id").press("Enter");
    await expect(missing(`Um${suffix}`)).toBeVisible();

    // O teto do perfil é 4: se o envio tivesse contado duas vezes, a quarta visita já seria negada.
    for (const name of [`Dois${suffix}`, `Tres${suffix}`, `Quatro${suffix}`]) {
      await page.goto(`/invocador/br1/${name}/BR1`);
      await expect(missing(name)).toBeVisible();
    }
    await page.goto(`/invocador/br1/Cinco${suffix}/BR1`);
    await expect(page.getByRole("heading", { name: "Muitas buscas em pouco tempo" })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("a busca mostra que está carregando e não envia duas vezes", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let searches = 0;
  await page.route(
    (url) => url.pathname === "/busca",
    async (route) => {
      searches += 1;
      await held;
      await route.continue();
    },
  );

  await page.goto("/");
  const form = page.locator("form").filter({ has: page.locator("#busca-home-riot-id") });
  const button = form.locator("button[type=submit]");
  await form.locator("#busca-home-riot-id").fill("E2E#BR1");
  await form.locator("#busca-home-riot-id").press("Enter");

  await expect(button).toHaveText("Buscando…");
  await expect(button).toHaveAttribute("aria-busy", "true");
  // Enter de novo e um segundo clique não podem virar outro envio.
  await form.locator("#busca-home-riot-id").press("Enter");
  await button.click({ force: true });
  await page.waitForTimeout(500);
  expect(searches).toBe(1);

  release();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");

  await page.goBack();
  await expect(button).toHaveText("Buscar");
  await expect(button).toHaveAttribute("aria-busy", "false");
});

test("o botão só volta a Buscar quando o perfil já está na tela", async ({ page }) => {
  // Segura um pedido direto do perfil. Sem o 307 do proxy, o roteador faria esse pedido depois de
  // confirmar /busca, com a página vazia e o botão já liberado.
  await page.route(
    (url) => url.pathname.startsWith("/invocador/"),
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    },
  );
  await page.goto("/");

  // Anota cada estado da barra, que não sai da tela durante a navegação.
  await page.evaluate(() => {
    const states: string[] = [];
    Object.assign(window, { states });
    new MutationObserver(() => {
      const label = document.querySelector("body > header button[type=submit]")?.textContent;
      states.push(`${label} ${location.pathname}`);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });

  await page.locator("#busca-topo-riot-id").fill("E2E#BR1");
  await page.locator("#busca-topo-riot-id").press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");

  const states = await page.evaluate(() => (window as unknown as { states: string[] }).states);
  expect(states).toContain("Buscando… /");
  expect(states.filter((state) => state.endsWith(" /busca"))).toEqual([]);
});

test("o redirecionamento da busca fica no host pedido", async ({ request }) => {
  const response = await request.get("/busca?riotId=E2E%23BR1&region=br1", {
    maxRedirects: 0,
    headers: { host: "exemplo.test" },
  });

  expect(response.status()).toBe(307);
  // O Next devolve caminho relativo quando o destino é o mesmo host; absoluto, tem de ser o pedido.
  const location = new URL(response.headers().location ?? "", "http://exemplo.test");
  expect(location.host).toBe("exemplo.test");
  expect(location.pathname).toBe("/invocador/br1/E2E/BR1");
});

test("sem JavaScript a busca continua chegando ao perfil", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  try {
    await page.goto("/");
    await page.locator("#busca-topo-riot-id").fill("E2E#BR1");
    await page.locator("#busca-topo-riot-id").press("Enter");
    await expect(page).toHaveURL(/\/invocador\/br1\/E2E\/BR1$/);
  } finally {
    await context.close();
  }
});
