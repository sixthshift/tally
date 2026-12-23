import { cn } from "@sixthshift/design-system/utils";
import { isUsable } from "../../domain/card";
import type { CardStatus } from "../../domain/ledger";

/** How many tones src/styles/cards.css has for usable cards. */
export const TONES = 5;

/** A shop's tone: the same for every card of theirs, on every phone. Pure. */
export function toneOf(merchant: string): number {
  let hash = 0;
  for (const letter of merchant.trim().toLowerCase()) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return hash % TONES;
}

/** Spread on an element to make it look like the card. A card nobody can spend has no colour. */
export function cardTone(merchant: string, status: CardStatus = "active", className?: string) {
  return { "data-tone": isUsable({ status }) ? toneOf(merchant) : "spent", className: cn("card-tone", className) } as const;
}
