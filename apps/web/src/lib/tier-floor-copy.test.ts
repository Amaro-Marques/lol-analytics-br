import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TIER_FLOOR_LABEL, TIER_FLOOR_TOOLTIP } from "./meta-view";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");

function source(relativePath: string): string {
  return readFileSync(join(src, relativePath), "utf8");
}

describe("textos visíveis da coluna Piso", () => {
  it("usa o rótulo Piso e o tooltip da taxa compatível a 95%", () => {
    expect(TIER_FLOOR_LABEL).toBe("Piso");
    expect(TIER_FLOOR_TOOLTIP).toBe("menor taxa de vitória ainda compatível com os jogos, a 95%");
  });

  it("aplica o rótulo e o tooltip no cabeçalho, na ordenação, na legenda e no aria-label", () => {
    const table = source("components/tier-table.tsx");
    const page = source("app/meta/page.tsx");

    for (const file of [table, page]) {
      expect(file).not.toContain(">Wilson<");
      expect(file).not.toContain("limite inferior de Wilson");
      expect(file).not.toContain("limite de Wilson");
      expect(file).toContain("TIER_FLOOR_TOOLTIP");
    }

    expect(table).toContain("{TIER_FLOOR_LABEL}");
    expect(table).toContain("title={TIER_FLOOR_TOOLTIP}");
    expect(table).toContain("aria-label={`${TIER_FLOOR_LABEL}: ${TIER_FLOOR_TOOLTIP}`}");
    expect(table).toContain("tierListCaption(");
    expect(source("lib/tier-list-params.ts")).toContain(
      "ordenada pelo piso (${TIER_FLOOR_TOOLTIP})",
    );
    expect(page).toContain("ranking do piso ({TIER_FLOOR_TOOLTIP})");
    expect(page).toContain("piso (${TIER_FLOOR_TOOLTIP})");
  });
});
