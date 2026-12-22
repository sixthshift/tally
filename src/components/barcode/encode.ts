/**
 * Turns a card number into barcode geometry with bwip-js, on the device.
 *
 * bwip-js draws an SVG string. Rather than inject that string as HTML, its
 * `<path>` elements are read back into plain data and rendered as React
 * elements, so nothing from the drawing is ever parsed as markup by the browser.
 *
 * The named encoders (`code128`, `qrcode`, `ean13`) are imported instead of
 * `toSVG`, which links every one of bwip-js's ~100 symbologies into the bundle.
 * They come from `bwip-js/generic`: the platform-neutral build, the same in the
 * browser and in node tests, and an entry whose types resolve under
 * `moduleResolution: "bundler"` (the root entry only names browser and node conditions).
 */
import { code128, drawingSVG, ean13, qrcode } from "bwip-js/generic";

export type BarcodeFormat = "code128" | "qr" | "ean13";

/** One `<path>` of the drawing. 1D barcodes are stroked bars; QR codes are filled squares. */
export type BarcodePath = { d: string; strokeWidth?: number; fillRule?: "evenodd" };

export type EncodedBarcode = { ok: true; width: number; height: number; paths: BarcodePath[] } | { ok: false; message: string };

export const FORMAT_NAMES: Record<BarcodeFormat, string> = {
  code128: "Code 128",
  qr: "QR",
  ean13: "EAN-13",
};

/** Card numbers are saved without spaces (spec §3.2); typed ones may still have them. */
export function compactNumber(value: string): string {
  return value.replace(/\s+/g, "");
}

/** The EAN-13 check digit for the first twelve digits. */
function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

/** A plain-English reason the number can't be this format, or null if it can. */
export function barcodeProblem(format: BarcodeFormat, value: string): string | null {
  if (value === "") return "There's no card number to draw.";
  if (format === "ean13") {
    if (!/^\d+$/.test(value)) return "An EAN-13 barcode holds digits only. Check the number, or choose Code 128.";
    if (value.length !== 12 && value.length !== 13) {
      return `An EAN-13 barcode needs 12 or 13 digits. This number has ${value.length}.`;
    }
    if (value.length === 13 && Number(value[12]) !== ean13CheckDigit(value.slice(0, 12))) {
      return "The last digit isn't a valid EAN-13 check digit. Check the number, or choose Code 128.";
    }
  }
  return null;
}

const PATH = /<path\b([^>]*)\/>/g;
const ATTRIBUTE = /([a-z-]+)="([^"]*)"/g;
const VIEWBOX = /viewBox="0 0 (\d+(?:\.\d+)?) (\d+(?:\.\d+)?)"/;

function readPaths(svg: string): BarcodePath[] {
  const paths: BarcodePath[] = [];
  for (const [, attributes = ""] of svg.matchAll(PATH)) {
    const found = new Map<string, string>();
    for (const [, name = "", value = ""] of attributes.matchAll(ATTRIBUTE)) found.set(name, value);
    const d = found.get("d");
    if (d === undefined) continue;
    const strokeWidth = found.get("stroke-width");
    paths.push({
      d,
      ...(strokeWidth === undefined ? {} : { strokeWidth: Number(strokeWidth) }),
      ...(found.get("fill-rule") === "evenodd" ? { fillRule: "evenodd" as const } : {}),
    });
  }
  return paths;
}

function draw(format: BarcodeFormat, text: string): string {
  // Padding is the quiet zone a scanner needs on each side, in bwip-js's units.
  if (format === "qr") return qrcode({ bcid: "qrcode", text, scale: 4, padding: 8 }, drawingSVG());
  const linear = { text, scale: 2, height: 18, paddingwidth: 12, paddingheight: 2 };
  return format === "ean13" ? ean13({ ...linear, bcid: "ean13" }, drawingSVG()) : code128({ ...linear, bcid: "code128" }, drawingSVG());
}

/**
 * Encodes `value` (spaces ignored) as `format`. Never throws: anything bwip-js
 * refuses comes back as `{ ok: false, message }` for the page to show inline.
 */
export function encodeBarcode(format: BarcodeFormat, value: string): EncodedBarcode {
  const text = compactNumber(value);
  const problem = barcodeProblem(format, text);
  if (problem !== null) return { ok: false, message: problem };
  try {
    const svg = draw(format, text);
    const box = VIEWBOX.exec(svg);
    const paths = readPaths(svg);
    if (box === null || paths.length === 0) throw new Error("bwip-js drew nothing");
    return { ok: true, width: Number(box[1]), height: Number(box[2]), paths };
  } catch {
    return { ok: false, message: `This number can't be drawn as a ${FORMAT_NAMES[format]} barcode. Check the number, or choose another type.` };
  }
}
