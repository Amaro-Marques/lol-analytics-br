import { describe, expect, it } from "vitest";

import { formatPurgeDate, purgePatchReport, type PatchPurgePlan } from "./purge-matches";

const sample: PatchPurgePlan = {
  region: "br1",
  patch: "16.8",
  keep: false,
  matches: 2,
  participants: 4,
  firstStartedAt: new Date("2026-12-01T00:00:00.000Z"),
  lastStartedAt: new Date("2026-12-02T03:04:05.000Z"),
  markCurrent: true,
  purged: false,
  reason: null,
};

describe("relatório da limpeza", () => {
  it("formata datas e o caso sem data", () => {
    expect(formatPurgeDate(null)).toBe("-");
    expect(formatPurgeDate(new Date("2026-12-01T00:00:00.000Z"))).toBe("2026-12-01T00:00:00.000Z");
  });

  it("monta a linha do patch com datas em ISO", () => {
    expect(purgePatchReport(sample)).toEqual({
      region: "br1",
      patch: "16.8",
      action: "sai",
      matches: 2,
      participants: 4,
      firstStartedAt: "2026-12-01T00:00:00.000Z",
      lastStartedAt: "2026-12-02T03:04:05.000Z",
      markCurrent: true,
      reason: null,
    });
  });
});
