import { describe, expect, it } from "vitest";
import { backoffMs } from "./retry";

describe("backoffMs", () => {
  it("dobra a cada tentativa, com jitter entre metade e o teto", () => {
    expect(backoffMs(0, () => 0)).toBe(250);
    expect(backoffMs(0, () => 1)).toBe(500);
    expect(backoffMs(2, () => 0)).toBe(1000);
  });

  it("não passa de 8 segundos", () => {
    expect(backoffMs(10, () => 1)).toBe(8000);
  });
});
