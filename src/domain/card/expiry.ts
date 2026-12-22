import type { CardView } from "./view";

/**
 * What is known about when a card expires: a date, a person's word that it
 * never does, or neither. Only a person's choice makes it `none` (docs/spec.md §3.2).
 */
export type Expiry = "date" | "none" | "unknown";

/**
 * Which of the three a card is. Ask this rather than reading `noExpiry`: a
 * phone's copy stored before that field existed lacks it, which is `unknown`.
 */
export function expiryOf(card: Pick<CardView, "expiresOn"> & Partial<Pick<CardView, "noExpiry">>): Expiry {
  if (card.expiresOn !== null) return "date";
  return card.noExpiry ? "none" : "unknown";
}
