import { compareEntries, type Entry, voidedIds } from "./entry";

/**
 * A card's balance in cents (docs/spec.md §5): the latest non-voided `check`
 * in ledger order, plus the non-voided top-ups after it, minus the non-voided
 * spends after it. Entries before that check don't count. A card with no check
 * has balance 0. The result is never clamped, so it can be negative.
 *
 * `entries` are one card's entries, in any order.
 */
export function balanceOf(entries: readonly Entry[]): number {
  const voided = voidedIds(entries);
  const live = entries.filter((entry) => entry.kind !== "void" && !voided.has(entry.id)).sort(compareEntries);

  let lastCheck = -1;
  for (let i = live.length - 1; i >= 0; i--) {
    if (live[i]!.kind === "check") {
      lastCheck = i;
      break;
    }
  }
  if (lastCheck === -1) return 0;

  let balance = live[lastCheck]!.amountCents;
  for (const entry of live.slice(lastCheck + 1)) {
    if (entry.kind === "topup") balance += entry.amountCents;
    else if (entry.kind === "spend") balance -= entry.amountCents;
  }
  return balance;
}
