// Card numbers are stored with spaces stripped and shown in groups of four (docs/spec.md §3.2).

function compact(number: string): string {
  return number.replace(/\s+/g, "");
}

/** The last four characters of a number, for `card.number_last4`; the whole number if shorter. */
export function numberLast4(number: string): string {
  return compact(number).slice(-4);
}

/**
 * "1234567890123456" → "1234 5678 9012 3456". A short last group stays short.
 * Only an all-digit number is grouped: one with letters or dashes, such as
 * "UBER-GIFT-ABCD-1234", already has the shape its issuer printed, and fours
 * would cut it in the wrong places.
 */
export function groupNumber(number: string): string {
  const compacted = compact(number);
  return /^\d+$/.test(compacted) ? compacted.replace(/(.{4})(?=.)/g, "$1 ") : compacted;
}
