// What PIN reveal (src/server/fns/reveal.ts) needs from the cards work, as
// ports. The step-up lives beside login; the PIN, its decryption and the
// audit table belong to cards, and `fromCards` below is them. Tests swap
// them with `setRevealPorts`.
import audits from "../../db/models/audit/repo";
import { visibleCard } from "../cards/access";
import { decryptString } from "../crypto";

/**
 * The decrypted PIN of a card the user may see, or null when there is no such
 * card, it is not in one of the user's live wallets, or it has no PIN. All
 * three must look the same (docs/spec.md §7.2), so they share null.
 * Implementations must check membership through `requireMember`/`walletIdsOf`.
 */
export type PinSource = (userId: string, cardId: string) => Promise<string | null>;

/** An audit row for a card's history: who revealed its PIN, or was refused, and when (§7.3). */
export type RevealAudit = { userId: string; cardId: string; action: "reveal_pin" | "reveal_pin_refused"; at: string };

/** Append one row to the `audit` table. */
export type AuditWriter = (row: RevealAudit) => Promise<void>;

/** How many PINs the user has revealed (`reveal_pin` rows, not refusals) since `since`, an ISO timestamp. The rate limit counts these. */
export type RevealCounter = (userId: string, since: string) => Promise<number>;

export type RevealPorts = { pinOf: PinSource; audit: AuditWriter; revealsSince: RevealCounter };

const fromCards: RevealPorts = {
  pinOf: async (userId, cardId) => {
    const card = visibleCard(userId, cardId);
    return card?.pinEnc ? decryptString(card.pinEnc) : null;
  },
  audit: async (row) => audits.insert(row),
  revealsSince: async (userId, since) => audits.countSince(userId, "reveal_pin", since),
};

let current: RevealPorts = fromCards;

export function revealPorts(): RevealPorts {
  return current;
}

/** Replace some ports; returns a function that restores the previous set. For tests. */
export function setRevealPorts(ports: Partial<RevealPorts>): () => void {
  const previous = current;
  current = { ...current, ...ports };
  return () => {
    current = previous;
  };
}
