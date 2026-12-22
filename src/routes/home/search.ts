// Home's search (docs/spec.md §3.5): by merchant and label, and by the end of
// the card number, for "the Myer card ending 7890". Pure.
import { type CardWithBalance, expiryOf } from "../../domain/card";

/** Lower-case, accents folded, so "cafe" finds "Café". */
function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Whether `card` answers `query`. Every word must match the merchant or label; a run of three or more digits may match the number instead. */
export function matchesCard(card: Pick<CardWithBalance, "merchant" | "label" | "number">, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = fold(`${card.merchant} ${card.label ?? ""}`);
  const number = card.number?.replace(/\s+/g, "") ?? "";
  return words.every((word) => text.includes(word) || (/^\d{3,}$/.test(word) && number.includes(word)));
}

/** Cards a person can use at the register now: not archived, not expired, not used up. */
export function isUsable(card: Pick<CardWithBalance, "status">): boolean {
  return card.status === "active" || card.status === "expiring";
}

/** Usable cards with no date that nobody has said never expire. */
export function expiryUnknown(cards: readonly CardWithBalance[]): CardWithBalance[] {
  return cards.filter((card) => isUsable(card) && expiryOf(card) === "unknown");
}

/** The Expiring-soon section: usable cards expiring within 30 days, soonest first. */
export function expiringSoon(cards: readonly CardWithBalance[]): CardWithBalance[] {
  return cards
    .filter((card) => card.status === "expiring")
    .sort((a, b) => (a.daysToExpiry ?? 0) - (b.daysToExpiry ?? 0) || a.merchant.localeCompare(b.merchant));
}
