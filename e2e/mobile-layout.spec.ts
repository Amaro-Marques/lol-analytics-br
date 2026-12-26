import { expect, test, type Locator, type Page } from "@playwright/test";

/** Visitante próprio: os perfis abertos aqui não gastam o teto dos outros testes. */
test.use({ extraHTTPHeaders: { "x-e2e-visitor": "203.0.113.90" } });

const phone = { width: 360, height: 800 };
const tablet = { width: 768, height: 900 };

/** Mede a altura e confere que o topo, o meio e a base do alvo recebem o toque. */
async function expectTarget(target: Locator, minHeight: number) {
  await target.scrollIntoViewIfNeeded();
  const result = await target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const reached = [box.top + 2, box.top + box.height / 2, box.bottom - 2].every((y) =>
      element.contains(document.elementFromPoint(box.left + box.width / 2, y)),
    );
    return { height: box.height, reached };
  });
  expect(result.height).toBeGreaterThanOrEqual(minHeight);
  expect(result.reached).toBe(true);
}

async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(extra).toBeLessThanOrEqual(0);
}

test("a 360 px a aba da posição escolhida aparece sem rolar a página", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/meta?lane=sup");

  const selected = page.locator('nav[aria-label^="Posi"] [aria-current="page"]');
  await expect(selected).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("a 360 px nenhuma tela rola de lado, nem o ao vivo com nome largo", async ({ page }) => {
  await page.setViewportSize(phone);
  for (const path of ["/", "/meta?lane=mid", "/meta/103/mid", "/invocador/br1/E2E/BR1"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
  }

  await page.goto("/invocador/br1/E2E/BR1/ao-vivo");
  await expect(page.getByRole("link", { name: "W".repeat(16) })).toBeAttached();
  await expectNoSidewaysScroll(page);
});

test("a 360 px o botão da barra não muda de largura ao buscar", async ({ page }) => {
  await page.setViewportSize(phone);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === "/busca",
    async (route) => {
      await held;
      await route.continue();
    },
  );
  await page.goto("/meta");

  const field = page.locator("#busca-topo-riot-id");
  const button = page.locator("form").filter({ has: field }).locator("button[type=submit]");
  const widths = async () => [
    (await field.boundingBox())?.width,
    (await button.boundingBox())?.width,
  ];
  const idle = await widths();
  await field.fill("E2E#BR1");
  await field.press("Enter");

  await expect(button).toHaveText("Buscando…");
  expect(await widths()).toEqual(idle);
  expect(await button.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  release();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
});

for (const { label, viewport, minHeight } of [
  { label: "no celular têm 44 px", viewport: phone, minHeight: 44 },
  { label: "em tela maior têm ao menos 24 px", viewport: tablet, minHeight: 24 },
]) {
  test(`os alvos de toque ${label}`, async ({ page }) => {
    await page.setViewportSize(viewport);

    await page.goto("/");
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Pular para o conteúdo" });
    await expect(skip).toBeFocused();
    await expectTarget(skip, minHeight);
    await expectTarget(page.getByRole("link", { name: "Ver a tier list completa" }), minHeight);

    await page.goto("/meta?lane=mid");
    await expectTarget(page.getByRole("button", { name: "Aplicar" }), minHeight);
    await expectTarget(page.locator("thead a").first(), minHeight);
    const champion = page.locator("tbody tr").first().getByRole("link");
    await expectTarget(champion, minHeight);
    // O alvo cresce por cima do respiro da célula: a linha continua com a altura de antes.
    const row = await page.locator("tbody tr").first().boundingBox();
    expect(row?.height).toBeLessThanOrEqual(54);

    await page.goto("/meta/103/mid");
    await expectTarget(page.getByRole("link", { name: "Tier list de Meio" }), minHeight);

    await page.goto("/invocador/br1/E2E/BR1");
    await expectTarget(page.getByRole("button", { name: "Atualizar" }), minHeight);

    await page.goto("/nada-aqui");
    await expectTarget(page.getByRole("link", { name: "Ver a tier list" }), minHeight);
    await expectTarget(page.getByRole("link", { name: "Voltar ao início" }), minHeight);

    await page.goto("/invocador/br1/SemLol/BR1");
    await expectTarget(page.getByRole("link", { name: "Voltar ao início" }), minHeight);

    await page.goto("/invocador/br1/sem-tag");
    await expectTarget(page.getByRole("link", { name: "Ver a tier list" }), minHeight);

    // Fora de partida há dois "Ver perfil": o do cabeçalho e o do aviso.
    await page.goto("/invocador/br1/Aliado1/BR1/ao-vivo");
    await expect(page.getByRole("heading", { name: "Fora de partida" })).toBeVisible();
    const profileLinks = page.getByRole("link", { name: "Ver perfil" });
    await expect(profileLinks).toHaveCount(2);
    for (const link of await profileLinks.all()) await expectTarget(link, minHeight);
  });
}
