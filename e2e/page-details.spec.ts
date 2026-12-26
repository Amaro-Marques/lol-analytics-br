import { expect, test, type Page } from "@playwright/test";

test("as duas páginas 404 têm título próprio, também depois de carregar", async ({ page }) => {
  for (const path of [
    "/nada-aqui",
    "/meta/naoexiste",
    "/meta/ahri/xyz",
    "/invocador/br1/ab/BR1",
    "/invocador/br1/E2E",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await page.waitForLoadState("networkidle");
    await expect(page, path).toHaveTitle("Página não encontrada | LoL Analytics BR");
  }
});

test("as duas buscas da tela têm nomes diferentes para o leitor de tela", async ({ page }) => {
  for (const path of ["/", "/busca?riotId=x", "/invocador/br1/E2E"]) {
    await page.goto(path);
    await expect(page.getByRole("search", { name: "Busca rápida de invocador" })).toBeVisible();
    await expect(page.getByRole("search", { name: "Buscar invocador", exact: true })).toBeVisible();
    await expect(page.getByRole("search"), path).toHaveCount(2);
  }
});

/** Onde os cartões dos destaques (ou do esqueleto) começam e terminam, em relação à lista. */
async function highlightBoxes(page: Page) {
  return page
    .locator("main ul")
    .first()
    .evaluate((list) => {
      const area = list.getBoundingClientRect();
      return [...list.children].map((item) => {
        const box = item.getBoundingClientRect();
        return {
          left: Math.round(box.left - area.left),
          right: Math.round(area.right - box.right),
          top: Math.round(box.top - area.top),
        };
      });
    });
}

test("os destaques da home não deixam buraco entre 640 e 1023 px", async ({ page }) => {
  for (const width of [640, 768, 1023]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Melhores do patch/ })).toBeVisible();
    const boxes = await highlightBoxes(page);
    expect(boxes).toHaveLength(5);
    // O primeiro ocupa a linha; os outros quatro fecham duas linhas de dois.
    expect(boxes[0], `${width}px`).toMatchObject({ left: 0, right: 0 });
    expect(boxes[4]?.right, `${width}px`).toBe(0);
    expect(new Set(boxes.map((box) => box.top)).size).toBe(3);
  }

  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Melhores do patch/ })).toBeVisible();
  expect(new Set((await highlightBoxes(page)).map((box) => box.top)).size).toBe(1);
});

test("no celular o sublinhado da aba não encosta no botão Buscar", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/meta");

  const tab = await page.locator('header nav a[aria-current="page"]').boundingBox();
  const button = await page.locator("header button[type=submit]").boundingBox();
  // O sublinhado fica na base da aba.
  expect((button?.y ?? 0) - ((tab?.y ?? 0) + (tab?.height ?? 0))).toBeGreaterThanOrEqual(6);
});

test("as opções de região usam as cores do tema", async ({ page }) => {
  await page.goto("/");

  const option = page.locator("#busca-topo-regiao option").first();
  await expect(option).toHaveCSS("color", "rgb(230, 233, 239)");
  await expect(option).toHaveCSS("background-color", "rgb(26, 33, 48)");
});
