import { describe, expect, it } from "vitest";
import { limiterKey, limiterNamespace } from "./redis-limiter";

describe("limiterNamespace", () => {
  it("usa os 12 primeiros hex do SHA-256 e não devolve a chave", () => {
    const namespace = limiterNamespace("RGAPI-secret-value");
    expect(namespace).toMatch(/^[0-9a-f]{12}$/);
    expect(namespace).not.toContain("RGAPI");
    expect(limiterNamespace("RGAPI-secret-value")).toBe(namespace);
    expect(limiterNamespace("RGAPI-outra")).not.toBe(namespace);
  });

  it("monta a chave sem ambiente", () => {
    expect(limiterKey("ab12cd34ef56", "r:americas")).toBe("riot-limit:v1:ab12cd34ef56:r:americas");
  });
});
