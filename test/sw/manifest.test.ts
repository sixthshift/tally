// Stand-in for the "installable" audit: what Chrome checks before offering
// to install, read straight from public/, plus the colours matching the theme.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const pub = (p: string) => resolve(root, "public", p.replace(/^\//, ""));

type Icon = { src: string; sizes: string; type?: string; purpose?: string };
type Manifest = Record<string, unknown> & { icons: Icon[] };

const manifest = JSON.parse(readFileSync(pub("manifest.webmanifest"), "utf8")) as Manifest;
const theme = readFileSync(resolve(root, "src/styles/theme.css"), "utf8");
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngDimensions(bytes: Buffer): { width: number; height: number } {
  expect(bytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

const sizeOf = (icon: Icon) => Number(icon.sizes.split("x")[0]);
const pngIcons = manifest.icons.filter((icon) => icon.type === "image/png");

describe("manifest", () => {
  test("names Tally, starts at /, standalone and portrait", () => {
    expect(manifest).toMatchObject({ name: "Tally", short_name: "Tally", start_url: "/", scope: "/", display: "standalone", orientation: "portrait" });
  });

  test("colours are the theme's plum and paper", () => {
    expect(manifest.theme_color).toBe("#8c447c");
    expect(manifest.background_color).toBe("#fafafc");
    expect(theme).toContain("--color-brand-600: #8c447c");
    expect(theme).toContain("--color-neutral-50: #fafafc");
  });

  test("PNG icons of 192 and 512, a maskable one, and every file exists at its declared size", () => {
    expect(pngIcons.some((icon) => !icon.purpose && sizeOf(icon) === 192)).toBe(true);
    expect(pngIcons.some((icon) => !icon.purpose && sizeOf(icon) === 512)).toBe(true);
    expect(pngIcons.some((icon) => icon.purpose === "maskable" && sizeOf(icon) >= 512)).toBe(true);
    for (const icon of pngIcons) {
      const { width, height } = pngDimensions(readFileSync(pub(icon.src)));
      expect([width, height], icon.src).toEqual([sizeOf(icon), sizeOf(icon)]);
    }
    expect(readFileSync(pub("icons/icon.svg"), "utf8")).toMatch(/^<svg /);
  });

  test("the apple-touch icon is 180 square", () => {
    expect(pngDimensions(readFileSync(pub("apple-touch-icon.png")))).toEqual({ width: 180, height: 180 });
  });
});
