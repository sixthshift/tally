import type { Database } from "bun:sqlite";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { Barcode } from "../../../domain/card";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { nowIso } from "../columns";
import { card } from "./schema";

/** A card as stored: the number and PIN still ciphertext. */
export type CardRow = {
  id: string;
  walletId: string;
  merchant: string;
  label: string | null;
  numberEnc: string | null;
  numberLast4: string | null;
  pinEnc: string | null;
  barcode: Barcode;
  currency: string;
  expiresOn: string | null;
  noExpiry: boolean;
  balanceUrl: string | null;
  notes: string | null;
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

/** The columns an edit may change; ciphertext already made by the caller. */
export type CardFields = Partial<
  Pick<CardRow, "merchant" | "label" | "numberEnc" | "numberLast4" | "pinEnc" | "barcode" | "currency" | "expiresOn" | "noExpiry" | "balanceUrl" | "notes">
>;

/** What may be read of a deleted card: nothing that opens or spends it. */
export type DeletedCardRow = Pick<CardRow, "id" | "walletId" | "merchant" | "label" | "currency"> & { deletedAt: string };

export type NewCard = Omit<CardRow, "archivedAt" | "createdAt" | "updatedAt">;

const columns = {
  id: card.id,
  walletId: card.walletId,
  merchant: card.merchant,
  label: card.label,
  numberEnc: card.numberEnc,
  numberLast4: card.numberLast4,
  pinEnc: card.pinEnc,
  barcode: card.barcode,
  currency: card.currency,
  expiresOn: card.expiresOn,
  noExpiry: card.noExpiry,
  balanceUrl: card.balanceUrl,
  notes: card.notes,
  archivedAt: card.archivedAt,
  createdBy: card.createdBy,
  createdAt: card.createdAt,
  updatedAt: card.updatedAt,
};

const live = isNull(card.deletedAt);

/**
 * Cards, always scoped by the wallets the caller may see (docs/spec.md §7.2):
 * every read takes `walletIds` (from `walletIdsOf`) rather than trusting a
 * card id alone. Deleted cards are invisible to all of them but `locate` and
 * `listDeletedIn`, which never read a number, PIN or note.
 */
export function cardRepository(db: Database) {
  const dz = orm(db);

  function get(id: string, walletIds: readonly string[]): CardRow | null {
    if (walletIds.length === 0) return null;
    return (
      dz
        .select(columns)
        .from(card)
        .where(and(eq(card.id, id), inArray(card.walletId, [...walletIds]), live))
        .get() ?? null
    );
  }

  /** Update a live card's columns and stamp `updated_at`. False when it is gone. */
  function update(id: string, fields: CardFields & { walletId?: string; archivedAt?: string | null; deletedAt?: string }, now: Date): boolean {
    return (
      dz
        .update(card)
        .set({ ...fields, updatedAt: nowIso(now) })
        .where(and(eq(card.id, id), live))
        .returning({ id: card.id })
        .all().length > 0
    );
  }

  return {
    /** A live card in one of `walletIds`, or null: unknown, deleted and not-yours all look the same. */
    get,

    /** Every live card in `walletIds`, by merchant. */
    listIn(walletIds: readonly string[]): CardRow[] {
      if (walletIds.length === 0) return [];
      return dz
        .select(columns)
        .from(card)
        .where(and(inArray(card.walletId, [...walletIds]), live))
        .orderBy(asc(card.merchant), asc(card.id))
        .all();
    },

    /** Which wallet a card is in and when it was deleted (null: it wasn't), if that wallet is one of `walletIds`; else null. */
    locate(id: string, walletIds: readonly string[]): { walletId: string; deletedAt: string | null } | null {
      if (walletIds.length === 0) return null;
      return (
        dz
          .select({ walletId: card.walletId, deletedAt: card.deletedAt })
          .from(card)
          .where(and(eq(card.id, id), inArray(card.walletId, [...walletIds])))
          .get() ?? null
      );
    },

    /** Every deleted card in `walletIds`, latest first. */
    listDeletedIn(walletIds: readonly string[]): DeletedCardRow[] {
      if (walletIds.length === 0) return [];
      return dz
        .select({
          id: card.id,
          walletId: card.walletId,
          merchant: card.merchant,
          label: card.label,
          currency: card.currency,
          deletedAt: sql<string>`${card.deletedAt}`,
        })
        .from(card)
        .where(and(inArray(card.walletId, [...walletIds]), isNotNull(card.deletedAt)))
        .orderBy(desc(card.deletedAt), asc(card.id))
        .all();
    },

    insert(row: NewCard, now: Date = new Date()): void {
      const at = nowIso(now);
      dz.insert(card)
        .values({ ...row, createdAt: at, updatedAt: at })
        .run();
    },

    update(id: string, fields: CardFields, now: Date = new Date()): boolean {
      return update(id, fields, now);
    },

    move(id: string, walletId: string, now: Date = new Date()): boolean {
      return update(id, { walletId }, now);
    },

    /** Archive keeps the first archiving time; unarchive clears it. Set only by a person (docs/spec.md §3.4). */
    setArchived(id: string, archived: boolean, now: Date = new Date()): boolean {
      const row = dz.select({ archivedAt: card.archivedAt }).from(card).where(eq(card.id, id)).get();
      return update(id, { archivedAt: archived ? (row?.archivedAt ?? nowIso(now)) : null }, now);
    },

    /** Soft delete: the row, its entries and photos stay; every read here skips it. */
    softDelete(id: string, now: Date = new Date()): boolean {
      return update(id, { deletedAt: nowIso(now) }, now);
    },

    /** Undo a soft delete. Everything else about the card is as it was. */
    restore(id: string, now: Date = new Date()): void {
      dz.update(card)
        .set({ deletedAt: null, updatedAt: nowIso(now) })
        .where(eq(card.id, id))
        .run();
    },
  };
}

export type CardRepository = ReturnType<typeof cardRepository>;

/** The repository over the application database. Tests build their own with `cardRepository(db)`. */
export default lazy(getDb, cardRepository);
