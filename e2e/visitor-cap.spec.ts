import { expect, test } from "@playwright/test";

test("estourar o teto de perfil mostra a mensagem de muitas buscas", async ({ browser }) => {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-e2e-visitor": "203.0.113.80" },
  });
  const page = await context.newPage();
  try {
    for (const name of ["Umxx", "Dois", "Tres", "Quatr"]) {
      await page.goto(`/invocador/br1/${name}/BR1`);
      await expect(
        page.getByRole("heading", { level: 1, name: new RegExp(`Não encontramos ${name}#BR1`) }),
      ).toBeVisible();
    }

    await page.goto("/invocador/br1/Cinco/BR1");
    await expect(page.getByRole("heading", { name: "Muitas buscas em pouco tempo" })).toBeVisible();
    await expect(
      page.getByText("Perfis vistos há pouco continuam abrindo.", { exact: false }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("abrir o ao vivo não pré-carrega o perfil do aliado", async ({ browser }) => {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-e2e-visitor": "203.0.113.81" },
  });
  const page = await context.newPage();
  const allyRequests: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/\/invocador\/br1\/Aliado\d+\/BR1\/?$/.test(path)) allyRequests.push(path);
  });
  try {
    await page.goto("/invocador/br1/E2E/BR1/ao-vivo");
    await expect(page.getByText("Time azul")).toBeVisible();
    await page.mouse.wheel(0, 2400);
    await page.waitForTimeout(1500);
    expect(allyRequests).toEqual([]);

    await page.getByRole("link", { name: "Aliado1" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Aliado1");
  } finally {
    await context.close();
  }
});
