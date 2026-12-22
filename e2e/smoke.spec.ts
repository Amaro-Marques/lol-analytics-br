import { expect, test } from "@playwright/test";

const champion = /Ahri|Campeão 103/;

test("a home busca um Riot ID válido e rejeita um inválido", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const home = page.locator("form").filter({ has: page.locator("#busca-home-riot-id") });
  await home.locator("#busca-home-riot-id").fill("ab");
  await home.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByRole("heading", { name: "Riot ID inválido" })).toBeVisible();

  await page.goto("/");
  const again = page.locator("form").filter({ has: page.locator("#busca-home-riot-id") });
  await again.locator("#busca-home-riot-id").fill("E2E#BR1");
  await again.getByRole("button", { name: "Buscar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await expect(page.getByText("Brasil, nível 42")).toBeVisible();
  await expect(page.getByText("Diamante I").first()).toBeVisible();
  await expect(page.getByText("Ahri").first()).toBeVisible();
});

test("a tier list mostra o patch semeado, sem depender da ordem", async ({ page }) => {
  await page.goto("/meta");
  await expect(page.getByRole("heading", { name: "Tier list" })).toBeVisible();
  await expect(page.getByText(/Patch 16\.99/)).toBeVisible();
  await expect(page.getByRole("link", { name: champion })).toBeVisible();
});

test("a página do campeão abre com os jogos semeados", async ({ page }) => {
  await page.goto("/meta/103/mid");
  await expect(page.getByRole("heading", { level: 1, name: champion })).toBeVisible();
  await expect(page.getByText("Patch 16.99, ranqueada solo/duo no Brasil")).toBeVisible();
  await expect(
    page
      .locator("div")
      .filter({ has: page.getByText("Jogos no patch", { exact: true }) })
      .locator("dd"),
  ).toHaveText("400");
});

test("a região inválida é 404 e o invocador desconhecido mostra o Riot ID buscado", async ({
  page,
}) => {
  await page.goto("/invocador/xx/E2E/BR1");
  await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();

  await page.goto("/invocador/br1/Ninguem/BR1");
  await expect(
    page.getByRole("heading", { level: 1, name: /Não encontramos Ninguem#BR1 em/ }),
  ).toBeVisible();
  await expect(page.locator("#busca-ausente-riot-id")).toHaveValue("Ninguem#BR1");
});

test("um endereço inexistente é 404 com as regiões do ambiente em execução", async ({ page }) => {
  const response = await page.goto("/nao-existe");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
  // O CI faz o build com INGEST_REGIONS=kr e sobe o site com br1.
  const options = page.locator("#busca-topo-regiao option");
  await expect(options).toHaveCount(1);
  await expect(options).toHaveAttribute("value", "br1");
});

test("a partida ao vivo lista os times do jogador", async ({ page }) => {
  await page.goto("/ao-vivo");
  await expect(page.getByRole("heading", { name: "Partida ao vivo" })).toBeVisible();

  const form = page.locator("form").filter({ has: page.locator("#busca-ao-vivo-riot-id") });
  await form.locator("#busca-ao-vivo-riot-id").fill("E2E#BR1");
  await form.getByRole("button", { name: "Ver partida" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E");
  await expect(page.getByText("Time azul")).toBeVisible();
  await expect(page.getByText("Time vermelho")).toBeVisible();
  await expect(page.getByText("Diamante I").first()).toBeVisible();
});
