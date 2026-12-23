// The barcode: what bwip-js draws for each format, the plain reasons given for a
// number a format can't hold, and the markup the card page and preview get.
import { renderToString } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { Barcode } from "../../src/components/barcode/Barcode";
import { barcodeProblem, encodeBarcode } from "../../src/components/barcode/encode";
import { FullScreenBarcode } from "../../src/components/barcode/FullScreenBarcode";

describe("encodeBarcode", () => {
  test.each([
    ["code128", "6280 1234 5678"],
    ["qr", "https://example.com/card/123"],
    ["ean13", "5901234123457"],
    ["ean13", "590123412345"],
  ] as const)("draws %s for %j", (format, value) => {
    const result = encodeBarcode(format, value);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.width).toBeGreaterThan(0);
    expect(result.height).toBeGreaterThan(0);
    expect(result.paths.length).toBeGreaterThan(0);
    for (const path of result.paths) expect(path.d).toMatch(/^M[\d .MLZ]+$/);
  });

  test("1D formats are stroked bars, QR is filled squares", () => {
    const linear = encodeBarcode("code128", "12345678");
    const square = encodeBarcode("qr", "12345678");
    expect(linear.ok && linear.paths.every((path) => path.strokeWidth !== undefined)).toBe(true);
    expect(square.ok && square.paths.every((path) => path.strokeWidth === undefined)).toBe(true);
    expect(square.ok && square.width === square.height).toBe(true);
  });

  test("ignores the spaces in a typed number", () => {
    expect(encodeBarcode("code128", "6280 1234")).toEqual(encodeBarcode("code128", "62801234"));
  });

  test.each([
    ["5901234abc457", "digits only"],
    ["12345", "12 or 13 digits. This number has 5"],
    ["59012341234570", "This number has 14"],
    ["5901234123458", "check digit"],
  ])("explains why EAN-13 can't hold %j", (value, reason) => {
    const result = encodeBarcode("ean13", value);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toContain(reason);
  });

  test("says so when there's no number at all", () => {
    expect(barcodeProblem("code128", "")).toMatch(/no card number/);
    expect(encodeBarcode("qr", "   ").ok).toBe(false);
  });

  test("never throws, whatever it's handed", () => {
    for (const value of ["\u0000", "😀".repeat(50), "x".repeat(5000)]) {
      for (const format of ["code128", "qr", "ean13"] as const) {
        expect(() => encodeBarcode(format, value)).not.toThrow();
      }
    }
  });
});

describe("Barcode markup", () => {
  test("draws an inline, labelled SVG, black on white", () => {
    const html = renderToString(<Barcode format="code128" value="62801234" />);
    expect(html).toContain("<svg");
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Code 128 barcode for 6280 1234"');
    expect(html).toContain("stroke-black");
    expect(html).toContain("bg-white");
    expect(html).not.toContain("<script");
  });

  test("a number the format can't hold is an inline message, not a crash", () => {
    const html = renderToString(<Barcode format="ean13" value="not-a-number" />);
    expect(html).not.toContain("<svg");
    expect(html).toContain('role="status"');
    expect(html).toContain("digits only");
  });

  test("format none renders nothing", () => {
    expect(renderToString(<Barcode format="none" value="62801234" />)).toBe("");
  });

  test("with onExpand it is a button named for what it does", () => {
    const html = renderToString(<Barcode format="qr" value="hello" onExpand={() => {}} />);
    expect(html).toMatch(/<button[^>]*aria-label="Show barcode full screen"/);
  });

  test("bars stretch to fill the height, which scans better; a QR code keeps its shape", () => {
    expect(renderToString(<Barcode format="code128" value="62801234" />)).toContain('preserveAspectRatio="none"');
    expect(renderToString(<Barcode format="ean13" value="9780201379624" />)).toContain('preserveAspectRatio="none"');
    expect(renderToString(<Barcode format="qr" value="hello" />)).not.toContain("preserveAspectRatio");
  });
});

test("FullScreenBarcode renders nothing on the server, open or closed", () => {
  expect(renderToString(<FullScreenBarcode open={false} onClose={() => {}} format="qr" value="x" balanceCents={0} />)).toBe("");
  expect(renderToString(<FullScreenBarcode open onClose={() => {}} format="qr" value="x" balanceCents={0} />)).toBe("");
});
