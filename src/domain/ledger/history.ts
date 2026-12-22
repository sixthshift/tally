import { compareEntries, type Entry, voidedIds } from "./entry";

export type HistoryEntry = Entry & {
  /** Cancelled by a void. Shown struck through (docs/spec.md §3.4). */
  voided: boolean;
  /** The card's balance once this entry and everything before it in ledger order is counted. */
  balanceAfterCents: number;
  /**
   * What a check found, minus the balance worked out just before it: negative
   * when the card held less than expected. Null for any other entry, a voided
   * check, and a check with no non-voided check before it to compare with.
   */
  gapCents: number | null;
  /** The card's first check, voided or not: its starting balance (docs/spec.md §5). */
  starting: boolean;
};

/**
 * A card's entries newest first, each with whether it was voided and the
 * running balance after it.
 *
 * The running balance follows `balanceOf`'s rules over the entries up to this
 * one, with voids applied from the whole history: a voided entry, and a void
 * itself, leave the balance as it was. Before the first check the balance is 0
 * and top-ups and spends don't move it. So the newest entry's `balanceAfterCents`
 * always equals `balanceOf(entries)`. Gaps follow the same rules, so an entry
 * that arrives late, or is undone, changes the gap of the check after it.
 */
export function history(entries: readonly Entry[]): HistoryEntry[] {
  const voided = voidedIds(entries);
  const ordered = [...entries].sort(compareEntries);

  let balance = 0;
  let checked = false;
  const startingId = ordered.find((entry) => entry.kind === "check")?.id;
  const rows: HistoryEntry[] = [];
  for (const entry of ordered) {
    const isVoided = voided.has(entry.id);
    let gapCents: number | null = null;
    if (!isVoided) {
      if (entry.kind === "check") {
        if (checked) gapCents = entry.amountCents - balance;
        balance = entry.amountCents;
        checked = true;
      } else if (checked && entry.kind === "topup") {
        balance += entry.amountCents;
      } else if (checked && entry.kind === "spend") {
        balance -= entry.amountCents;
      }
    }
    rows.push({ ...entry, voided: isVoided, balanceAfterCents: balance, gapCents, starting: entry.id === startingId });
  }
  return rows.reverse();
}
