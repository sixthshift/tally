// Text that can be read: the theme's grey text against every surface it sits
// on (src/styles/theme.css), in both themes, at WCAG AA's 4.5:1 for small text.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../../src/styles/theme.css"), "utf8");
const light = css.slice(css.indexOf(":root:not([data-theme])"), css.indexOf(':root[data-theme="dark"]'));
const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));

/** A token's colour as #rrggbb, following `var()` into the palette. */
function colour(theme: string, token: string): string {
  const value = new RegExp(`--${token}: ([^;]+);`).exec(theme)?.[1] ?? "";
  if (value === "white") return "#ffffff";
  const named = /^var\(--(.+)\)$/.exec(value)?.[1];
  return named === undefined ? value : colour(css, named);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

describe.each([
  ["light", light],
  ["dark", dark],
])("%s", (_name, theme) => {
  test.each(["bg-normal", "bg-subtle", "bg-subtle-hovered"])("grey text on %s", (surface) => {
    for (const token of ["fg-subtle", "fg-subtle-hovered", "fg-subtle-pressed"]) {
      expect(contrast(colour(theme, token), colour(theme, surface)), token).toBeGreaterThanOrEqual(4.5);
    }
  });
});
