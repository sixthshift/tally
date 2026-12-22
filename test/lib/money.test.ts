// Money as text and back: cents format exactly, the minus is a real minus, and
// typed dollars become cents with no float drift and no silent rounding.
import { describe, expect, test } from "vitest";
import { formatCents, formatDelta, MINUS, parseDollars } from "../../src/lib/money";

describe("formatCents", () => {
  test("formats AUD in en-AU with grouping and two decimals", () => {
    expect(formatCents(123450)).toBe("$1,234.50");
    expect(formatCents(1240)).toBe("$12.40");
    expect(formatCents(5)).toBe("$0.05");
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(100_000_000)).toBe("$1,000,000.00");
  });

  test("negatives take a real minus sign before the dollar sign", () => {
    expect(formatCents(-1240)).toBe("−$12.40");
    expect(formatCents(-1240).startsWith(MINUS)).toBe(true);
    expect(formatCents(-1240)).not.toContain("-");
    expect(formatCents(-1)).toBe("−$0.01");
  });

  test("negative zero is plain zero", () => {
    expect(formatCents(-0)).toBe("$0.00");
  });

  test("keeps every digit of very large amounts, beyond what a float division would", () => {
    expect(formatCents(900_719_925_474_099)).toBe("$9,007,199,254,740.99");
    expect(formatCents(29)).toBe("$0.29");
  });

  test("takes another currency code", () => {
    // Intl puts a no-break space between the code and the number.
    expect(formatCents(150, "USD")).toBe("USD\u00a01.50");
  });

  test("refuses anything that isn't a whole number of cents", () => {
    expect(() => formatCents(12.5)).toThrow(RangeError);
    expect(() => formatCents(Number.NaN)).toThrow(RangeError);
    expect(() => formatCents(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => formatCents(2 ** 53)).toThrow(RangeError);
  });
});

describe("formatDelta", () => {
  test("signs both directions", () => {
    expect(formatDelta(-1240)).toBe("−$12.40");
    expect(formatDelta(2000)).toBe("+$20.00");
  });

  test("zero has no sign", () => {
    expect(formatDelta(0)).toBe("$0.00");
  });

  test("groups thousands", () => {
    expect(formatDelta(-123456)).toBe("−$1,234.56");
  });

  test("refuses fractions of a cent", () => {
    expect(() => formatDelta(0.5)).toThrow(RangeError);
  });
});

describe("parseDollars", () => {
  test.each([
    ["12.4", 1240],
    ["12.40", 1240],
    ["12", 1200],
    ["12.", 1200],
    [".5", 50],
    ["0.05", 5],
    ["0", 0],
    ["0.00", 0],
    ["$12.40", 1240],
    ["1,234.56", 123456],
    ["$1,234,567", 123456700],
    ["  7.5  ", 750],
    ["007", 700],
  ])("%j is %i cents", (input, cents) => {
    expect(parseDollars(input)).toBe(cents);
  });

  test("never drifts the way float arithmetic does", () => {
    // 0.29 * 100 is 28.999999999999996 and 1.15 * 100 is 114.99999999999999 in floats.
    expect(parseDollars("0.29")).toBe(29);
    expect(parseDollars("1.15")).toBe(115);
    expect(parseDollars("4.35")).toBe(435);
    expect(parseDollars("19.99")).toBe(1999);
  });

  test("rejects a third decimal place rather than rounding it away", () => {
    expect(parseDollars("12.345")).toBeNull();
    expect(parseDollars("0.001")).toBeNull();
  });

  test.each([
    [""],
    ["   "],
    ["."],
    ["$"],
    ["$."],
    ["abc"],
    ["12a"],
    ["1 2"],
    ["-5"],
    ["+5"],
    ["−5"],
    ["1e3"],
    ["12..4"],
    ["1.2.3"],
    ["1,23"],
    ["12,34.5"],
    [",123"],
    ["$$5"],
    ["5$"],
    ["Infinity"],
    ["NaN"],
  ])("%j is not an amount", (input) => {
    expect(parseDollars(input)).toBeNull();
  });

  test("rejects amounts too large to hold as exact cents", () => {
    expect(parseDollars("90071992547409.91")).toBe(9_007_199_254_740_991);
    expect(parseDollars("90071992547409.92")).toBeNull();
    expect(parseDollars("99999999999999999999")).toBeNull();
  });

  test("round-trips with formatCents", () => {
    for (const cents of [0, 1, 99, 100, 1240, 123456, 100_000_000]) {
      expect(parseDollars(formatCents(cents))).toBe(cents);
    }
  });
});
