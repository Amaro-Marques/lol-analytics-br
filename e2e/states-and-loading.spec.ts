import { expect, test } from "@playwright/test";

// Visitante próprio e novo a cada execução: o teto de perfil fica no Redis.
const visitor = `198.51.101.${1 + Math.floor(Math.random() * 250)}`;
test.use({ extraHTTPHeaders: { "x-e2e-visitor": visitor } });

test("conta que existe e não tem LoL na região tem texto próprio", async ({ page }) => {
  await page.goto("/invocador/br1/SemLol/BR1");

  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "SemLol#BR1 não tem League of Legends no Brasil",
  );
  await expect(page.getByText("Não encontramos")).toHaveCount(0);
  await expect(page.locator("#busca-ausente-riot-id")).toHaveValue("SemLol#BR1");
});

test("endereço de invocador inválido é 404, explica o formato e busca", async ({ page }) => {
  // Nome curto demais e endereço sem a tag, que é o que sobra de "Nome#TAG" digitado na barra.
  for (const path of ["/invocador/br1/ab/BR1", "/invocador/br1/E2E"]) {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    await expect(page.locator("#conteudo")).toContainText("Nome#TAG");
  }

  await page.locator("#busca-invalida-riot-id").fill("E2E#BR1");
  await page.locator("#busca-invalida-riot-id").press("Enter");
  await expect(page).toHaveURL(/\/invocador\/br1\/E2E\/BR1$/);
});

test("a 360 px o piso aparece na tier list só quando é a ordem", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const row = page.getByRole("row").filter({ hasText: "Ahri" });

  await page.goto("/meta?lane=mid");
  await expect(row.getByText("Piso 51", { exact: false })).toBeVisible();
  const overflow = await page
    .getByRole("table")
    .evaluate((table) => table.scrollWidth - (table.parentElement?.clientWidth ?? 0));
  expect(overflow).toBeLessThanOrEqual(0);

  await page.goto("/meta?lane=mid&sort=vitorias");
  await expect(row).toBeVisible();
  await expect(row.getByText("Piso", { exact: false })).toHaveCount(0);
});

test("a arte principal da home e a do campeão têm prioridade", async ({ page }) => {
  await page.goto("/");
  const first = page.locator('section[aria-labelledby="destaques"] li').first();
  const splash = first.locator('img[sizes*="16rem"]');
  await expect(splash).toHaveAttribute("loading", "eager");
  await expect(splash).toHaveAttribute("fetchpriority", "high");

  await page.goto("/meta/ahri/mid");
  await expect(page.locator('#conteudo header img[sizes*="78rem"]')).toHaveAttribute(
    "fetchpriority",
    "high",
  );
});
