import type { PatchSample } from "@lol/db/aggregation";
import { ROLES } from "@lol/shared/roles";
import { describe, expect, it, vi } from "vitest";
import { choosePatch } from "./meta";

vi.mock("next/cache", () => ({ unstable_cache: (query: unknown) => query }));

/** As cinco posições com `ranked` campeões com amostra; `overrides` muda uma ou outra. */
function patchSamples(
  patch: string,
  ranked: number,
  overrides: Readonly<Record<string, number>> = {},
  games = 1000,
): PatchSample[] {
  return ROLES.map((role) => ({ patch, role, ranked: overrides[role] ?? ranked, games }));
}

describe("choosePatch", () => {
  it("usa o mais novo quando ele está pronto", () => {
    const samples = [...patchSamples("16.24", 40), ...patchSamples("16.25", 10)];

    expect(choosePatch(samples)).toEqual({ patch: "16.25", pending: null });
  });

  it("não considera pronto um patch com 9 campeões numa posição", () => {
    const samples = [...patchSamples("16.24", 10), ...patchSamples("16.25", 40, { UTILITY: 9 })];

    expect(choosePatch(samples)).toEqual({ patch: "16.24", pending: "16.25" });
  });

  it("não considera pronto um patch sem uma das posições", () => {
    const newest = patchSamples("16.25", 40).filter((sample) => sample.role !== "JUNGLE");

    expect(choosePatch([...patchSamples("16.24", 10), ...newest])).toEqual({
      patch: "16.24",
      pending: "16.25",
    });
  });

  it("sem nenhum pronto, usa o de mais campeões com amostra, mesmo com menos jogos", () => {
    expect(choosePatch([...patchSamples("16.24", 3), ...patchSamples("16.25", 1)])).toEqual({
      patch: "16.24",
      pending: "16.25",
    });
    expect(choosePatch([...patchSamples("16.24", 1), ...patchSamples("16.25", 3)])).toEqual({
      patch: "16.25",
      pending: null,
    });
  });

  it("com o mesmo número de campeões com amostra, usa o de mais jogos", () => {
    const older = patchSamples("16.24", 0, {}, 300);
    const newer = patchSamples("16.25", 0, {}, 2);

    expect(choosePatch([...older, ...newer])).toEqual({ patch: "16.24", pending: "16.25" });
    expect(
      choosePatch([...patchSamples("16.24", 0, {}, 2), ...patchSamples("16.25", 0, {}, 300)]),
    ).toEqual({ patch: "16.25", pending: null });
  });

  it("no empate de campeões com amostra e de jogos, usa o mais novo", () => {
    expect(choosePatch([...patchSamples("16.24", 0), ...patchSamples("16.25", 0)])).toEqual({
      patch: "16.25",
      pending: null,
    });
  });

  it("ordena os patches como número: 16.10 é mais novo que 16.9", () => {
    const samples = [...patchSamples("16.10", 0), ...patchSamples("16.9", 20)];

    expect(choosePatch(samples)).toEqual({ patch: "16.9", pending: "16.10" });
  });

  it("usa o único patch que existe, mesmo sem amostra", () => {
    expect(choosePatch(patchSamples("16.25", 0))).toEqual({ patch: "16.25", pending: null });
  });

  it("devolve null sem nenhuma linha", () => {
    expect(choosePatch([])).toBeNull();
  });

  it("não volta ao terceiro patch, mesmo que só ele esteja pronto", () => {
    const samples = [
      ...patchSamples("16.23", 40),
      ...patchSamples("16.24", 2),
      ...patchSamples("16.25", 1),
    ];

    expect(choosePatch(samples)).toEqual({ patch: "16.24", pending: "16.25" });
  });
});
