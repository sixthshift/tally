// The client's queued entries, pushed in a batch (docs/spec.md §5, §6, §8).
//
// - Idempotent: an id already stored, on the same card by the same user, is
//   accepted again, so a retry after a lost response or a crash is safe. That
//   holds even if the user can no longer see the card: told it was refused,
//   they would have it logged a second time.
// - A batch that says someone else logged it is refused whole, before anything
//   is read or stored: the phone's session changed hands. The author always
//   comes from the session.
// - Each entry is checked with the ledger's `validateEntry` against its card's
//   stored entries, and rejected with that reason.
// - A card that isn't in one of the user's wallets (unknown, moved away,
//   someone else's) is `not_found`, whichever it is.
// - A deleted card, or one whose wallet is deleted, still takes entries from
//   that wallet's members, or a spend already made would be missing if it is
//   restored. `onDeleted` names them.
// - The batch runs in ledger order (`occurredAt`, then id), so a spend and the
//   void that undoes it, sent together, both land. Voids go after everything
//   else in the batch: only a void's validity depends on other entries, so
//   this gives the same answers as strict time order, and still lands an undo
//   whose phone clock stepped back between the spend and the undo.
// - The batch is one transaction, so a backup taken by another process
//   (src/cli/backup.ts) never holds half of one.
import { createServerFn } from "@tanstack/react-start";
import entries from "../../db/models/entry/repo";
import { compareEntries, type Entry, validateEntry } from "../../domain/ledger";
import { OTHER_USER_MESSAGE, PostEntriesInput, type PostEntriesResult } from "../../domain/sync";
import { requireUser } from "../auth/session";
import { cardState } from "../cards/access";
import { getDb } from "../core/db";
import { ConflictError } from "../core/errors";

function voidsLast(a: Entry, b: Entry): number {
  return Number(a.kind === "void") - Number(b.kind === "void") || compareEntries(a, b);
}

export const postEntries = createServerFn({ method: "POST" })
  .validator(PostEntriesInput)
  .handler(async ({ data }): Promise<PostEntriesResult> => {
    const me = await requireUser();
    if (data.loggedBy !== undefined && data.loggedBy !== me.id) throw new ConflictError(OTHER_USER_MESSAGE);
    const result: PostEntriesResult = { accepted: [], rejected: [] };
    const batch: Entry[] = data.entries.map((e) => ({ ...e, createdBy: me.id })).sort(voidsLast);
    // Each card's ledger, read once and extended as its entries are accepted.
    const ledgers = new Map<string, { entries: Entry[]; deleted: boolean } | null>();
    const ledgerOf = (cardId: string) => {
      if (!ledgers.has(cardId)) {
        const state = cardState(me.id, cardId);
        ledgers.set(cardId, state && { entries: entries.forCard(cardId), deleted: state === "deleted" });
      }
      return ledgers.get(cardId)!;
    };
    const accept = (id: string, deleted: boolean) => {
      result.accepted.push(id);
      if (deleted) result.onDeleted = [...(result.onDeleted ?? []), id];
    };
    const receivedAt = new Date();

    getDb()
      .transaction(() => {
        for (const entry of batch) {
          const ledger = ledgerOf(entry.cardId);
          const stored = entries.get(entry.id);
          // The same entry sent again. Asked before who can see the card.
          if (stored?.cardId === entry.cardId && stored.createdBy === me.id) {
            accept(entry.id, ledger?.deleted ?? false);
            continue;
          }
          // An id taken by anything else reveals nothing about it.
          if (!ledger || stored) {
            result.rejected.push({ id: entry.id, reason: "not_found" });
            continue;
          }
          const verdict = validateEntry(entry, ledger.entries);
          if (!verdict.ok) {
            result.rejected.push({ id: entry.id, reason: verdict.reason });
            continue;
          }
          // Stored in canonical ISO form, so text order in SQL is time order.
          const row = { ...entry, occurredAt: new Date(entry.occurredAt).toISOString() };
          entries.insert(row, receivedAt);
          ledger.entries.push(row);
          accept(entry.id, ledger.deleted);
        }
      })
      .immediate();
    return result;
  });
