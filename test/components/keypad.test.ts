// The keypad's rules, one key at a time: what each key does to the typed
// amount, which keys are refused and why, and how the amount reads.
import { describe, expect, test } from "vitest";
import { centsToTyped, displayTyped, type KeypadKey, pressKey } from "../../src/components/card/keypad";

/** Presses each key in turn, ignoring refusals, as a person tapping would. */
function typeKeys(keys: KeypadKey[]): string {
  return keys.reduce((value, key) => {
    const result = pressKey(value, key);
    return result.ok ? result.value : value;
  }, "");
}

describe("pressKey", () => {
  test("digits append", () => {
    expect(typeKeys(["1", "2", ".", "4"])).toBe("12.4");
  });

  test("a decimal point first becomes 0.", () => {
    expect(typeKeys([".", "5"])).toBe("0.5");
  });

  test("a leading zero is replaced, not kept", () => {
    expect(typeKeys(["0", "5"])).toBe("5");
    expect(typeKeys(["0", "0", "0"])).toBe("0");
    expect(typeKeys(["0", ".", "0", "5"])).toBe("0.05");
  });

  test("refuses a third decimal place, and says why", () => {
    expect(pressKey("12.34", "5")).toEqual({ ok: false, reason: "Two decimal places at most." });
    expect(typeKeys(["1", ".", "2", "3", "4"])).toBe("1.23");
  });

  test("refuses a second decimal point", () => {
    expect(pressKey("1.2", ".").ok).toBe(false);
  });

  test("refuses an eighth dollar digit", () => {
    expect(typeKeys(["1", "2", "3", "4", "5", "6", "7", "8"])).toBe("1234567");
    expect(pressKey("1234567", "8")).toEqual({ ok: false, reason: "That's too large for a gift card." });
    expect(pressKey("1234567", ".").ok).toBe(true);
  });

  test("backspace removes the last character, and does nothing when empty", () => {
    expect(pressKey("12.4", "backspace")).toEqual({ ok: true, value: "12." });
    expect(pressKey("12.", "backspace")).toEqual({ ok: true, value: "12" });
    expect(pressKey("", "backspace")).toEqual({ ok: true, value: "" });
  });
});

describe("displayTyped", () => {
  test("shows the amount as typed, grouped, with the dollar sign", () => {
    expect(displayTyped("")).toBe("$0");
    expect(displayTyped("12")).toBe("$12");
    expect(displayTyped("12.")).toBe("$12.");
    expect(displayTyped("12.4")).toBe("$12.4");
    expect(displayTyped("1234567.89")).toBe("$1,234,567.89");
    expect(displayTyped("0.")).toBe("$0.");
  });

  test("takes the currency's own sign", () => {
    expect(displayTyped("5", "USD")).toBe("USD 5");
  });
});

test("centsToTyped gives the shortest string a person would type", () => {
  expect(centsToTyped(3760)).toBe("37.60");
  expect(centsToTyped(3705)).toBe("37.05");
  expect(centsToTyped(3700)).toBe("37");
  expect(centsToTyped(5)).toBe("0.05");
  expect(centsToTyped(0)).toBe("0");
});
