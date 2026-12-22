// What the pages see, worked out from the local copy. Pure: the hooks in
// ../data.ts memoise these over the store's state.
import type { CardWithBalance } from "../../domain/card";
import { balanceOf, cardStatus, daysToExpiry, type HistoryEntry, history } from "../../domain/ledger";
import type { Departure, EntryView, Snapshot } from "../../domain/sync";

/** One line of a card's history, newest first (docs/spec.md §3.4). */
export type HistoryRow = EntryView &
  Pick<HistoryEntry, "voided" | "balanceAfterCents" | "gapCents" | "starting"> & {
    /** Logged on this phone and not yet accepted by the server. */
    pending: boolean;
    /** Who undid it, when `voided`: their name, and their id (so the page can say "You"). */
    voidedBy?: string;
    voidedById?: string;
  };

/**
 * Every entry the phone knows: the snapshot's, then the outbox's. An entry in
 * both (accepted, but the outbox not yet cleared) counts once.
 */
export function mergedEntries(snapshot: Snapshot | undefined, outbox: readonly EntryView[]): EntryView[] {
  const known = snapshot?.entries ?? [];
  const ids = new Set(known.map((entry) => entry.id));
  return [...known, ...outbox.filter((entry) => !ids.has(entry.id))];
}

export function entriesByCard(entries: readonly EntryView[]): Map<string, EntryView[]> {
  const byCard = new Map<string, EntryView[]>();
  for (const entry of entries) {
    const list = byCard.get(entry.cardId);
    if (list) list.push(entry);
    else byCard.set(entry.cardId, [entry]);
  }
  return byCard;
}

/** Each card with its balance from `balanceOf`, its status and days to expiry, sorted by merchant. `today` is `YYYY-MM-DD`. */
export function cardsWithBalance(snapshot: Snapshot | undefined, byCard: ReadonlyMap<string, readonly EntryView[]>, today: string): CardWithBalance[] {
  if (!snapshot) return [];
  return (
    snapshot.cards
      .map((card) => {
        const balanceCents = balanceOf(byCard.get(card.id) ?? []);
        return {
          ...card,
          balanceCents,
          status: cardStatus({ balanceCents, expiresOn: card.expiresOn, archivedAt: card.archivedAt, today }),
          daysToExpiry: daysToExpiry(card.expiresOn, today),
        };
      })
      // Numeric, so "Amazon 2" comes before "Amazon 10".
      .sort((a, b) => a.merchant.localeCompare(b.merchant, "en-AU", { sensitivity: "base", numeric: true }))
  );
}

/** One card's history rows, newest first, with running balances and pending marks. */
export function historyRows(entries: readonly EntryView[], pendingIds: ReadonlySet<string>): HistoryRow[] {
  const voidedBy = new Map<string, { id: string; name: string }>();
  for (const entry of entries)
    if (entry.kind === "void" && entry.refEntryId !== null) voidedBy.set(entry.refEntryId, { id: entry.createdBy, name: entry.createdByName });
  // history() spreads each entry, so the EntryView fields ride along.
  return (history(entries) as (HistoryEntry & EntryView)[]).map((row) => ({
    ...row,
    pending: pendingIds.has(row.id),
    ...(row.voided ? { voidedBy: voidedBy.get(row.id)?.name, voidedById: voidedBy.get(row.id)?.id } : {}),
  }));
}

/** What `useSnapshot()` returns (docs/spec.md §9). */
export type SnapshotView = {
  /** `loading` until the local copy has been read once. */
  status: "loading" | "ready";
  /** Undefined when this phone has no copy yet. */
  me: Snapshot["me"] | undefined;
  wallets: Snapshot["wallets"];
  /** Active and archived cards, balances included, sorted by merchant. */
  cards: CardWithBalance[];
  /** One card's history rows, newest first. */
  entriesFor: (cardId: string) => HistoryRow[];
  audits: Snapshot["audits"];
  /** Cards deleted, or moved out of sight, lately (docs/spec.md §3.6). Empty in a copy from before they were sent. */
  departures: Departure[];
};

/** The page's view of the local copy. Pure, apart from caching `entriesFor` per card. */
export function snapshotView(state: { status: "loading" | "ready"; snapshot?: Snapshot; outbox: readonly EntryView[] }, today: string): SnapshotView {
  const byCard = entriesByCard(mergedEntries(state.snapshot, state.outbox));
  // Pending means the server doesn't have it yet: an id already in the snapshot isn't.
  const known = new Set(state.snapshot?.entries.map((entry) => entry.id));
  const pendingIds = new Set(state.outbox.filter((entry) => !known.has(entry.id)).map((entry) => entry.id));
  const rows = new Map<string, HistoryRow[]>();
  return {
    status: state.status,
    me: state.snapshot?.me,
    wallets: state.snapshot?.wallets ?? [],
    cards: cardsWithBalance(state.snapshot, byCard, today),
    entriesFor(cardId) {
      let found = rows.get(cardId);
      if (!found) {
        found = historyRows(byCard.get(cardId) ?? [], pendingIds);
        rows.set(cardId, found);
      }
      return found;
    },
    audits: state.snapshot?.audits ?? [],
    departures: state.snapshot?.departures ?? [],
  };
}
