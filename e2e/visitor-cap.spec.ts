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
