import { describe, expect, it } from "vitest";
import { comparePatches } from "./patch";

describe("comparePatches", () => {
  it("compara as partes como número: 16.9 vem antes de 16.10", () => {
    expect(comparePatches("16.9", "16.10")).toBeLessThan(0);
    expect(comparePatches("16.10", "16.9")).toBeGreaterThan(0);
    expect(["16.10", "15.24", "16.9"].toSorted(comparePatches)).toEqual(["15.24", "16.9", "16.10"]);
  });

  it("dá zero para o mesmo patch", () => {
    expect(comparePatches("16.24", "16.24")).toBe(0);
  });
});
