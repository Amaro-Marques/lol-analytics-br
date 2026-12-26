/**
 * Roda só no projeto `celular` (360 px, toque). Aqui fica o que se faz com o dedo; medidas de
 * alvo e de largura estão em `mobile-layout.spec.ts`.
 */
import { expect, test, type Page } from "@playwright/test";

/** Visitante próprio: os perfis abertos aqui não gastam o teto dos outros testes. */
test.use({ extraHTTPHeaders: { "x-e2e-visitor": "203.0.113.91" } });

async function expectNoSidewaysScroll(page: Page) {
  const extra = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(extra, page.url()).toBeLessThanOrEqual(0);
}

test("o menu do topo troca de tela pelo toque", async ({ page }) => {
  await page.goto("/");
  // Confere o próprio projeto: sem toque ou em outra largura, o resto do arquivo não vale.
  expect(
    await page.evaluate(() => [window.innerWidth, matchMedia("(pointer: coarse)").matches]),
  ).toEqual([360, true]);

  const menu = page.getByRole("navigation", { name: "Principal" });
  await menu.getByRole("link", { name: "Tier list" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Tier list" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Tier list" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await menu.getByRole("link", { name: "Ao vivo" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Partida ao vivo" })).toBeVisible();
  await expect(menu.getByRole("link", { name: "Ao vivo" })).toHaveAttribute("aria-current", "page");
  await expectNoSidewaysScroll(page);
});

test("a busca grande da home e a da barra abrem o perfil pelo toque", async ({ page }) => {
  for (const [path, id] of [
    ["/", "busca-home"],
    ["/meta", "busca-topo"],
  ] as const) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const field = page.locator(`#${id}-riot-id`);
    await field.tap();
    await field.fill("E2E#BR1");
    await page.locator("form").filter({ has: field }).getByRole("button", { name: "Buscar" }).tap();
    await expect(page).toHaveURL(/\/invocador\/br1\/E2E\/BR1$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
    await expectNoSidewaysScroll(page);
  }
});

test("a tier list é ordenada pelo controle que só existe no celular", async ({ page }) => {
  await page.goto("/meta?lane=mid");
  await page.waitForLoadState("networkidle");

  await page.getByLabel("Ordenar por").selectOption("vitorias");
  await page.getByRole("button", { name: "Aplicar" }).tap();

  await expect(page).toHaveURL(/[?&]sort=vitorias/);
  await expect(page.getByRole("status").filter({ hasText: /vit[óo]ria/i })).toBeVisible();
  await expectNoSidewaysScroll(page);
});

test("as abas de posição deslizam com o dedo, sem levar a página junto", async ({ page }) => {
  await page.goto("/meta?lane=top");
  await page.waitForLoadState("networkidle");

  const tabs = page.getByRole("navigation", { name: /^Posi/ });
  const left = () => tabs.evaluate((element) => element.scrollLeft);
  expect(await left()).toBe(0);
  // O gesto é dado em coordenadas da janela: a faixa precisa estar à vista.
  await tabs.scrollIntoViewIfNeeded();
  const box = await tabs.boundingBox();
  expect(box).not.toBeNull();

  // Toques crus do Chromium: é o navegador que decide rolar, como com o dedo.
  const session = await page.context().newCDPSession(page);
  const y = Math.round((box?.y ?? 0) + (box?.height ?? 0) / 2);
  const finger = (type: "touchStart" | "touchMove" | "touchEnd", x?: number) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y }],
    });
  await finger("touchStart", 320);
  for (let x = 300; x >= 60; x -= 20) await finger("touchMove", x);
  await finger("touchEnd");

  await expect.poll(left).toBeGreaterThan(100);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  const last = tabs.getByRole("link").last();
  await expect(last).toBeInViewport({ ratio: 1 });
  // Como no telefone, um toque dado durante o embalo só para a rolagem: toca de novo.
  await expect(async () => {
    await last.tap();
    await expect(page).toHaveURL(/lane=sup/, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(last).toHaveAttribute("aria-current", "page");
  await expectNoSidewaysScroll(page);
});

test("as telas de aviso e a do ao vivo cabem na largura do celular", async ({ page }) => {
  for (const path of [
    "/ao-vivo",
    "/busca?riotId=x",
    "/nada-aqui",
    "/invocador/br1/SemLol/BR1",
    "/invocador/br1/Ninguem/BR1",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSidewaysScroll(page);
  }
});
