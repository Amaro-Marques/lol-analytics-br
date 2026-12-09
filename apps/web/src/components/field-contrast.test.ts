import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { fieldClass } from "./ui";

/** Contraste WCAG 2.x entre duas cores #rrggbb. */
function contrast(foreground: string, background: string): number {
  const luminance = (hex: string) => {
    const value = Number.parseInt(hex.slice(1), 16);
    const channel = (shift: number) => {
      const srgb = ((value >> shift) & 255) / 255;
      return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  };
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");

function color(name: string): string {
  const match = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (match?.[1] === undefined) throw new Error(`cor ${name} ausente`);
  return match[1];
}

describe("borda dos campos", () => {
  it("mantém a borda dos painéis e usa outra cor nos campos", () => {
    expect(color("line")).toBe("#252e3f");
    expect(fieldClass).toContain("border-field-line");
    expect(fieldClass).not.toContain("border-line");
    expect(fieldClass).not.toContain("mist/50");
  });

  it("passa de 3:1 contra o fundo do campo, o ink e o painel", () => {
    const border = color("field-line");
    expect(contrast(border, color("raised"))).toBeGreaterThanOrEqual(3);
    expect(contrast(border, color("ink"))).toBeGreaterThanOrEqual(3);
    expect(contrast(border, color("panel"))).toBeGreaterThanOrEqual(3);
    expect(contrast(color("mist"), color("raised"))).toBeGreaterThanOrEqual(3);
    expect(contrast(color("mist"), color("ink"))).toBeGreaterThanOrEqual(3);
  });
});
