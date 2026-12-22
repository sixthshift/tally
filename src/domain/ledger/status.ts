export type CardStatus = "active" | "expiring" | "expired" | "empty" | "archived";

/** A card counts as expiring when it expires within this many days (docs/spec.md §3.5). */
export const EXPIRING_WITHIN_DAYS = 30;

const MS_PER_DAY = 86_400_000;

/**
 * Whole days from `today` to `expiresOn`, both `YYYY-MM-DD` calendar dates:
 * 0 on the expiry day, negative once it has passed, null with no date.
 * A card is usable through its expiry date.
 */
export function daysToExpiry(expiresOn: string | null, today: string): number | null {
  if (expiresOn === null) return null;
  return Math.round((dayNumber(expiresOn) - dayNumber(today)) / MS_PER_DAY);
}

/**
 * What a card is, for the home screen and its colour (docs/spec.md §3.5, §10).
 *
 * Precedence, first match wins: archived > expired > empty > expiring > active.
 * - archived: `archivedAt` is set, whatever else is true.
 * - expired: past its expiry date (the expiry day itself still counts as usable).
 * - empty: balance exactly 0.
 * - expiring: expires today or within `EXPIRING_WITHIN_DAYS` days.
 * - active: everything else, including a negative balance — that is shown in
 *   danger colour with "Check the balance", not hidden as empty.
 */
export function cardStatus(card: { balanceCents: number; expiresOn: string | null; archivedAt: string | null; today: string }): CardStatus {
  if (card.archivedAt !== null) return "archived";
  const days = daysToExpiry(card.expiresOn, card.today);
  if (days !== null && days < 0) return "expired";
  if (card.balanceCents === 0) return "empty";
  if (days !== null && days <= EXPIRING_WITHIN_DAYS) return "expiring";
  return "active";
}

function dayNumber(date: string): number {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year!, month! - 1, day!);
}
