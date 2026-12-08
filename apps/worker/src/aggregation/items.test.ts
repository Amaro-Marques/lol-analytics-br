import { describe, expect, it } from "vitest";
import { createItemGroupsLoader } from "./items";

const GROUPS = { completed: [3078], boots: [3047] };

describe("createItemGroupsLoader", () => {
  it("carrega cada patch uma vez só", async () => {
    const calls: string[] = [];
    const loader = createItemGroupsLoader(
      () => {},
      async (patch) => {
        calls.push(patch);
        return GROUPS;
      },
    );

    await loader("16.23");
    await loader("16.23");
    await loader("16.22");

    expect(calls).toEqual(["16.23", "16.22"]);
  });

  it("devolve null na falha, avisa e tenta de novo na próxima vez", async () => {
    const errors: string[] = [];
    let attempts = 0;
    const loader = createItemGroupsLoader(
      (patch) => errors.push(patch),
      async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("Data Dragon fora");
        return GROUPS;
      },
    );

    expect(await loader("16.23")).toBeNull();
    expect(await loader("16.23")).toEqual(GROUPS);
    expect(errors).toEqual(["16.23"]);
  });
});
