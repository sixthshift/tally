/**
 * Regenerates every file in public/icons, plus apple-touch-icon.png, from one
 * drawing: a tally mark (four strokes and the slash that gates them) in plum
 * on a cool mist ground. Run with `bun run icons` after changing it; the outputs are
 * committed.
 *
 * Three shapes come out of the one drawing:
 *   icon.svg, icon-192, icon-512   rounded square, purpose "any", mark full size
 *   maskable-512                   full-bleed square; Android crops it to a
 *                                  circle of 80% width, so the mark shrinks
 *                                  to clear that
 *   apple-touch-icon               full-bleed square at 180; iOS rounds it
 *                                  itself, and a radius here would double up
 *
 * Literal hex from src/styles/theme.css, not token vars: an app icon is a
 * baked asset and doesn't follow the light/dark toggle.
 */
import { Resvg } from "@resvg/resvg-js";

export const ICON_GROUND = "#fafafc"; // mist-50
export const ICON_STROKE = "#8c447c"; // plum-600, the brand fill
export const ICON_SLASH = "#5c2c51"; // plum-800
const CORNER_RADIUS = 112;

/** The furthest point of the mark from the centre is about 168 at scale 1; 1.2 keeps it inside the maskable safe radius of 205. */
const SCALE_FULL = 1.2;
const SCALE_SAFE = 1.05;

/** Four upright strokes, then the slash across them, around the centre of a 512 box at scale 1. */
function mark(scale: number): string {
  const xs = [-84, -28, 28, 84];
  const strokes = xs.map((x) => `<line x1="${x}" y1="-96" x2="${x}" y2="96" />`).join("");
  return [
    `<g transform="translate(256 256) scale(${scale})" stroke-linecap="round" fill="none">`,
    `<g stroke="${ICON_STROKE}" stroke-width="30">${strokes}</g>`,
    `<line x1="-136" y1="64" x2="136" y2="-64" stroke="${ICON_SLASH}" stroke-width="30" />`,
    "</g>",
  ].join("");
}

export function iconSvg({ cornerRadius, maskable }: { cornerRadius: number; maskable: boolean }): string {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">`,
    `<rect width="512" height="512" rx="${cornerRadius}" fill="${ICON_GROUND}" />`,
    mark(maskable ? SCALE_SAFE : SCALE_FULL),
    "</svg>",
  ].join("");
}

function png(source: string, width: number): Buffer {
  return new Resvg(source, { fitTo: { mode: "width", value: width } }).render().asPng();
}

if (import.meta.main) {
  const OUT = new URL("../public/", import.meta.url);
  const rounded = iconSvg({ cornerRadius: CORNER_RADIUS, maskable: false });
  const maskable = iconSvg({ cornerRadius: 0, maskable: true });
  const square = iconSvg({ cornerRadius: 0, maskable: false });

  const files: [string, Uint8Array | string][] = [
    ["icons/icon.svg", `${rounded}\n`],
    ["icons/icon-192.png", png(rounded, 192)],
    ["icons/icon-512.png", png(rounded, 512)],
    ["icons/maskable-512.png", png(maskable, 512)],
    ["apple-touch-icon.png", png(square, 180)],
  ];

  for (const [name, data] of files) {
    await Bun.write(new URL(name, OUT), data);
    const size = typeof data === "string" ? data.length : data.byteLength;
    console.log(`${name.padEnd(28)} ${size.toLocaleString()} bytes`);
  }
}
