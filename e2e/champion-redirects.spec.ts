import { expect, test } from "@playwright/test";

// Sem seguir o redirecionamento: o que importa é o status e o destino da primeira resposta.
const redirects = [
  { from: "/meta/Nami/sup", to: "/meta/nami/sup" },
  { from: "/meta/267", to: "/meta/nami" },
  { from: "/meta/nami/support", to: "/meta/nami/sup" },
  { from: "/meta/nami?posicao=utility", to: "/meta/nami/sup" },
  {
    from: "/meta/103/middle?build=abc&ordem=jogada",
    to: "/meta/ahri/mid?ordem=jogada&build=abc",
  },
  // Rota pedida sem dados do campeão: o endereço é corrigido primeiro, sem olhar as partidas.
  { from: "/meta/267/middle", to: "/meta/nami/mid" },
];

for (const { from, to } of redirects) {
  test(`${from} responde 308 para ${to}`, async ({ request }) => {
    const response = await request.get(from, { maxRedirects: 0 });

    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe(to);
  });
}

test("os endereços canônicos respondem 200", async ({ request }) => {
  for (const path of ["/meta/nami", "/meta/nami/sup", "/meta/ahri/mid?ordem=jogada&build=abc"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), path).toBe(200);
  }
});

test("rota sem partidas do campeão chega à página dele, sem 308", async ({ page, request }) => {
  // Depende dos dados, que mudam: o navegador não pode guardar este redirecionamento.
  const first = await request.get("/meta/nami/mid", { maxRedirects: 0 });
  expect(first.status()).toBe(200);

  await page.goto("/meta/nami/mid");
  await expect(page).toHaveURL(/\/meta\/nami$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nami");
});

test("campeão desconhecido no formato antigo continua 404", async ({ request }) => {
  const response = await request.get("/meta/naoexiste?posicao=mid", { maxRedirects: 0 });
  expect(response.status()).toBe(404);
});
