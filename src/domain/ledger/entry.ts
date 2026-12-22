// One line in a card's history (docs/spec.md §4, §5). Entries are append-only:
// the balance is worked out from them, never stored.

export const ENTRY_KINDS = ["check", "spend", "topup", "void"] as const;

export type EntryKind = (typeof ENTRY_KINDS)[number];

export type Entry = {
  /** A UUID made by the client, so an upload can be retried safely. */
  id: string;
  cardId: string;
  kind: EntryKind;
  /** Integer cents. Positive for spend and topup, non-negative for check, 0 for void. */
  amountCents: number;
  /** The entry a void cancels; null for every other kind. */
  refEntryId: string | null;
  note: string | null;
  /** ISO-8601 UTC timestamp from the client's clock. It decides order (§5). */
  occurredAt: string;
  createdBy: string;
};

/**
 * Ledger order: `occurredAt` ascending, ties broken by `id`.
 * Timestamps are compared as instants, not as text, so "…:00Z" and "…:00.000Z" are equal.
 */
export function compareEntries(a: Entry, b: Entry): number {
  const byTime = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
  if (byTime !== 0) return byTime;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/**
 * The ids of entries cancelled by a void.
 * A void only cancels a non-void entry: a void that names another void (which
 * `validateEntry` rejects) has no effect, so the void it names still stands.
 * A void cancels its target wherever the two fall in time — an undo logged on a
 * phone whose clock runs behind still undoes.
 */
export function voidedIds(entries: readonly Entry[]): Set<string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const voided = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== "void" || entry.refEntryId === null) continue;
    const target = byId.get(entry.refEntryId);
    if (target && target.kind !== "void") voided.add(target.id);
  }
  return voided;
}
