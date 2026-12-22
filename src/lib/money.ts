/**
 * Money is integer cents everywhere (spec §4). These turn cents into the text a
 * person reads, and the text a person types back into cents.
 *
 * Neither direction goes through a float. Formatting hands `Intl` a decimal
 * *string* built from the integer, and parsing does integer arithmetic on the
 * digits, so "0.29" is 29 cents and never 28.999….
 *
 * Every currency is assumed to have two minor-unit digits. True of AUD and of
 * every currency Tally is likely to meet; a zero-decimal currency like JPY would
 * need its own rule (multi-currency is out of scope for v1, spec §11).
 */

/** U+2212, the real minus sign. A hyphen-minus is too short beside tabular figures. */
export const MINUS = "−";

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string): Intl.NumberFormat {
  let found = formatters.get(currency);
  if (found === undefined) {
    found = new Intl.NumberFormat("en-AU", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    formatters.set(currency, found);
  }
  return found;
}

function assertCents(cents: number): void {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Expected a whole number of cents, got ${cents}`);
}

/** The magnitude of `cents` as a currency string with no sign: 123450 → "$1,234.50". */
function formatMagnitude(cents: number, currency: string): string {
  const abs = Math.abs(cents);
  const whole = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, "0");
  // A numeric string keeps every digit exactly; a number above 2^53 / 100 would not.
  return formatter(currency).format(`${whole}.${fraction}` as Intl.StringNumericLiteral);
}

/**
 * "$1,234.50" for 123450, "−$12.40" for -1240 (with a real minus sign).
 * Throws a RangeError for anything that isn't a safe whole number of cents.
 */
export function formatCents(cents: number, currency = "AUD"): string {
  assertCents(cents);
  const text = formatMagnitude(cents, currency);
  return cents < 0 ? `${MINUS}${text}` : text;
}

/**
 * A change to a balance, always signed: "−$12.40" for a spend, "+$20.00" for a
 * top up. Zero has no sign: "$0.00".
 */
export function formatDelta(deltaCents: number, currency = "AUD"): string {
  assertCents(deltaCents);
  const text = formatMagnitude(deltaCents, currency);
  if (deltaCents > 0) return `+${text}`;
  if (deltaCents < 0) return `${MINUS}${text}`;
  return text;
}

// An optional "$", then either a grouped whole part ("1,234") or plain digits,
// then an optional "." with up to two digits. At least one digit must appear
// somewhere, checked below, so "." and "$" alone are rejected.
const DOLLARS = /^\$?(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d{0,2}))?$/;

/**
 * Dollars as typed into cents: "12.4" → 1240, "$1,234.56" → 123456, ".5" → 50,
 * "12." → 1200.
 *
 * Returns null for anything else: empty input, letters, a sign, more than two
 * decimal places (rejected rather than rounded, so nothing is silently lost),
 * badly placed commas, or an amount too large to hold exactly.
 * Surrounding whitespace is ignored.
 */
export function parseDollars(input: string): number | null {
  const match = DOLLARS.exec(input.trim());
  if (match === null) return null;
  const whole = (match[1] ?? "").replaceAll(",", "");
  const fraction = match[2] ?? "";
  if (whole === "" && fraction === "") return null;
  const cents = Number(whole === "" ? "0" : whole) * 100 + Number(fraction.padEnd(2, "0"));
  // Number() of a digit string is exact up to 2^53, and isSafeInteger catches the rest.
  return Number.isSafeInteger(cents) ? cents : null;
}
