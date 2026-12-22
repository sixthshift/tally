import type { Database } from "bun:sqlite";
import { asc, eq, inArray } from "drizzle-orm";
import type { Entry } from "../../../domain/ledger";
import type { EntryView } from "../../../domain/sync";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { user } from "../auth/schema";
import { nowIso } from "../columns";
import { entry } from "./schema";

const columns = {
  id: entry.id,
  cardId: entry.cardId,
  kind: entry.kind,
  amountCents: entry.amountCents,
  refEntryId: entry.refEntryId,
  note: entry.note,
  occurredAt: entry.occurredAt,
  createdBy: entry.createdBy,
};

/**
 * Entries: append-only (docs/spec.md §4), so this has no update or delete.
 * Reads take card ids the caller has already scoped to the user's wallets.
 */
export function entryRepository(db: Database) {
  const dz = orm(db);

  return {
    /** Any entry by id, whoever's. For the idempotency check only; it is never returned to a client. */
    get(id: string): Entry | null {
      return dz.select(columns).from(entry).where(eq(entry.id, id)).get() ?? null;
    },

    /** One card's entries, in no particular order (the ledger sorts). */
    forCard(cardId: string): Entry[] {
      return dz.select(columns).from(entry).where(eq(entry.cardId, cardId)).all();
    },

    /** Entries of `cardIds` with who made them, in ledger order. */
    viewsFor(cardIds: readonly string[]): EntryView[] {
      if (cardIds.length === 0) return [];
      return dz
        .select({ ...columns, createdByName: user.name })
        .from(entry)
        .innerJoin(user, eq(user.id, entry.createdBy))
        .where(inArray(entry.cardId, [...cardIds]))
        .orderBy(asc(entry.occurredAt), asc(entry.id))
        .all();
    },

    insert(row: Entry, receivedAt: Date = new Date()): void {
      dz.insert(entry)
        .values({ ...row, receivedAt: nowIso(receivedAt) })
        .run();
    },
  };
}

export type EntryRepository = ReturnType<typeof entryRepository>;

/** The repository over the application database. Tests build their own with `entryRepository(db)`. */
export default lazy(getDb, entryRepository);
