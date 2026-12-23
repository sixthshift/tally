import type { CardStatus } from "../ledger";
import type { Barcode, PhotoSide } from "./input";

/** A card as the server sends it (docs/spec.md §8). It carries no balance: the client works that out. */
export type CardView = {
  id: string;
  walletId: string;
  merchant: string;
  label: string | null;
  /** Decrypted, for members only. What the barcode renders. */
  number: string | null;
  hasPin: boolean;
  barcode: Barcode;
  currency: string;
  /** `YYYY-MM-DD`, or null with no date: then `noExpiry` says why. */
  expiresOn: string | null;
  /** A person said it never expires. False with no date means nobody recorded it. Read the two through `expiryOf`. */
  noExpiry: boolean;
  balanceUrl: string | null;
  notes: string | null;
  archivedAt: string | null;
  photos: { id: string; side: PhotoSide }[];
  createdAt: string;
  updatedAt: string;
};

/** A card as the pages see it (docs/spec.md §9): the view plus what the ledger works out. */
export type CardWithBalance = CardView & {
  balanceCents: number;
  status: CardStatus;
  /** Days until expiry; 0 on the day, negative after, null with no date. */
  daysToExpiry: number | null;
};

/** A deleted card, for the people who can restore it. Never a number, PIN, photo or note (docs/spec.md §7.2). */
export type DeletedCardView = {
  id: string;
  walletId: string;
  merchant: string;
  label: string | null;
  currency: string;
  /** Worked out by the server: the phone has none of its entries. */
  balanceCents: number;
  deletedAt: string;
  deletedById: string | null;
  deletedByName: string | null;
};

/** Cards a person can use at the register now: not archived, not expired, not used up. */
export function isUsable(card: Pick<CardWithBalance, "status">): boolean {
  return card.status === "active" || card.status === "expiring";
}
