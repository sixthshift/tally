/**
 * The keypad's rules, as pure functions over the typed string. The string is
 * what the person has pressed ("12.4"), not a number, so a half-typed amount
 * like "12." survives and nothing passes through a float.
 */
import { formatCents } from "../../lib/money";

export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "backspace";

/** Seven digits of dollars: $9,999,999.99 is more than any gift card holds. */
const MAX_WHOLE_DIGITS = 7;

export type KeyResult = { ok: true; value: string } | { ok: false; reason: string };

/** What pressing `key` does to `value`. A refused key leaves the value as it was and says why. */
export function pressKey(value: string, key: KeypadKey): KeyResult {
  let next: string;
  if (key === "backspace") {
    next = value.slice(0, -1);
  } else if (key === ".") {
    if (value.includes(".")) return { ok: false, reason: "The amount already has a decimal point." };
    next = value === "" ? "0." : `${value}.`;
  } else {
    const [whole = "", fraction] = value.split(".");
    if (fraction !== undefined && fraction.length >= 2) return { ok: false, reason: "Two decimal places at most." };
    if (fraction === undefined && whole.length >= MAX_WHOLE_DIGITS) return { ok: false, reason: "That's too large for a gift card." };
    // A leading zero is replaced, so "0" then "5" reads "5", not "05".
    next = value === "0" ? key : `${value}${key}`;
  }
  return { ok: true, value: next };
}

/** The typed string for an amount in cents: 3760 → "37.60", 3700 → "37". For shortcuts like Whole balance. */
export function centsToTyped(cents: number): string {
  const whole = Math.trunc(cents / 100);
  const fraction = cents % 100;
  return fraction === 0 ? String(whole) : `${whole}.${String(fraction).padStart(2, "0")}`;
}

/** The currency's sign as en-AU writes it before the number: "$" for AUD, "USD " for US dollars. */
function currencyPrefix(currency: string): string {
  const zero = formatCents(0, currency);
  return zero.slice(0, zero.search(/\d/));
}

const grouping = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 0 });

/**
 * The typed amount as it should read while typing: "$1,234.5" for "1234.5".
 * The whole part is grouped; the fraction is shown exactly as typed so far.
 * Empty input reads as zero.
 */
export function displayTyped(value: string, currency = "AUD"): string {
  const prefix = currencyPrefix(currency);
  if (value === "") return `${prefix}0`;
  const [whole = "", fraction] = value.split(".");
  const grouped = grouping.format(Number(whole === "" ? "0" : whole));
  return fraction === undefined ? `${prefix}${grouped}` : `${prefix}${grouped}.${fraction}`;
}
