import { createRequire } from "node:module";
import path from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";

interface TestRedis {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: "KEEPTTL"): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  quit(): Promise<unknown>;
}

// O ioredis é dependência do web, não da raiz.
const { Redis } = createRequire(path.resolve("apps/web/package.json"))("ioredis") as {
  Redis: new (url: string) => TestRedis;
};

const profileKey = "profile:v4:br1:e2e#br1";
const lockKey = "profile-refresh:v1:br1:e2e#br1";

async function setMockLevel(request: APIRequestContext, level: number): Promise<void> {
  await request.get(`http://127.0.0.1:4010/__e2e__/level/${level}`);
}

test("o botão Atualizar respeita o intervalo e depois traz os dados novos", async ({
  page,
  request,
}) => {
  const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  try {
    await redis.del(profileKey, lockKey);
    await page.goto("/invocador/br1/E2E/BR1");

    const header = page.locator("main header");
    const button = header.getByRole("button", { name: "Atualizar" });
    await expect(header.getByText(/nível 42/)).toBeVisible();
    await expect(header.getByText("Atualizado agora há pouco")).toBeVisible();

    await setMockLevel(request, 43);
    await button.click();
    await expect(header.getByRole("status")).toContainText(
      "Este perfil foi atualizado há pouco. Você poderá atualizar de novo às",
    );
    await expect(header.getByText(/nível 42/)).toBeVisible();

    // Envelhece a entrada no Redis de teste, como se cinco minutos tivessem passado.
    const stored = JSON.parse((await redis.get(profileKey)) ?? "null") as { fetchedAtMs: number };
    stored.fetchedAtMs -= 5 * 60_000;
    await redis.set(profileKey, JSON.stringify(stored), "KEEPTTL");
    await page.reload();
    await expect(header.getByText("Atualizado há 5 min")).toBeVisible();

    await button.click();
    await expect(header.getByText(/nível 43/)).toBeVisible();
    await expect(header.getByText("Atualizado agora há pouco")).toBeVisible();
    await expect(header.getByRole("status")).toHaveText("Dados atualizados.");
    await expect(button).toBeEnabled();
  } finally {
    await setMockLevel(request, 42);
    await redis.del(profileKey, lockKey);
    await redis.quit();
  }
});
