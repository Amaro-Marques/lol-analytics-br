import { expect, test } from "@playwright/test";

// Temporário (H9a): força uma falha para conferir o envio do relatório. Removido no commit seguinte.
test("falha proposital", async ({ page }) => {
  await page.goto("/");
  expect(1).toBe(2);
});
