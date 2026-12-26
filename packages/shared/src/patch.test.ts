import { describe, expect, it } from "vitest";
import { comparePatches, patchFromGameVersion } from "./patch";

describe("patchFromGameVersion", () => {
  it("usa major e minor da versão do jogo", () => {
    expect(patchFromGameVersion("16.23.841.8428")).toBe("16.23");
  });

  it("recusa versões sem números no major e no minor", () => {
    expect(patchFromGameVersion("")).toBeNull();
    expect(patchFromGameVersion("16")).toBeNull();
    expect(patchFromGameVersion("abc.def")).toBeNull();
  });
});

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
