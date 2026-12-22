import type { Database } from "bun:sqlite";
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lte, notInArray, sql } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { cardName } from "../../../domain/card";
import type { AuditView, Departure } from "../../../domain/sync";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { user } from "../auth/schema";
import { card } from "../card/schema";
import { wallet, walletMember } from "../wallet/schema";
import { type AuditAction, audit } from "./schema";

export type NewAudit = {
  userId: string;
  cardId: string;
  action: AuditAction;
  at: string;
  /** For a move: the wallet the card left, and its name then. */
  from?: { walletId: string; cardName: string };
};

/** The audit trail: who revealed a PIN, moved, deleted or restored a card, and when. Append-only. */
export function auditRepository(db: Database) {
  const dz = orm(db);

  return {
    insert({ from, ...row }: NewAudit): void {
      dz.insert(audit)
        .values({ id: crypto.randomUUID(), ...row, fromWalletId: from?.walletId, cardName: from?.cardName })
        .run();
    },

    /** The trail of `cardIds`, with who did each thing, oldest first. */
    viewsFor(cardIds: readonly string[]): AuditView[] {
      if (cardIds.length === 0) return [];
      return dz
        .select({ id: audit.id, cardId: audit.cardId, userId: audit.userId, userName: user.name, action: audit.action, at: audit.at })
        .from(audit)
        .innerJoin(user, eq(user.id, audit.userId))
        .where(inArray(audit.cardId, [...cardIds]))
        .orderBy(asc(audit.at), asc(audit.id))
        .all();
    },

    /**
     * The cards that have left the user's sight since `since` (ISO), one line
     * each, in no particular order: the latest delete of a card that is still
     * deleted in one of their wallets, or the latest move out of one to a wallet
     * they aren't in. Only what happened while they were a member.
     */
    departuresFor(userId: string, since: string): Departure[] {
      const mine = dz
        .select({ id: walletMember.walletId })
        .from(walletMember)
        .innerJoin(wallet, eq(wallet.id, walletMember.walletId))
        .where(and(eq(walletMember.userId, userId), isNull(wallet.deletedAt)));
      const memberThen = (walletId: AnySQLiteColumn) =>
        and(eq(walletMember.walletId, walletId), eq(walletMember.userId, userId), lte(walletMember.createdAt, audit.at));
      const line = { id: audit.id, cardId: audit.cardId, userId: audit.userId, userName: user.name, at: audit.at };

      const deleted = dz
        .select({ ...line, merchant: card.merchant, label: card.label })
        .from(audit)
        .innerJoin(user, eq(user.id, audit.userId))
        .innerJoin(card, eq(card.id, audit.cardId))
        .innerJoin(walletMember, memberThen(card.walletId))
        .where(and(eq(audit.action, "delete_card"), gte(audit.at, since), isNotNull(card.deletedAt), inArray(card.walletId, mine)))
        .orderBy(asc(audit.at))
        .all()
        .map(({ merchant, label, ...row }) => ({ ...row, action: "delete_card" as const, name: cardName({ merchant, label }) }));
      const moved = dz
        // The name recorded with the move, never the card's own: it may have been renamed where they can't see.
        .select({ ...line, name: sql<string>`${audit.cardName}` })
        .from(audit)
        .innerJoin(user, eq(user.id, audit.userId))
        .innerJoin(card, eq(card.id, audit.cardId))
        .innerJoin(walletMember, memberThen(audit.fromWalletId))
        .where(and(eq(audit.action, "move_card"), gte(audit.at, since), inArray(audit.fromWalletId, mine), notInArray(card.walletId, mine)))
        .orderBy(asc(audit.at))
        .all()
        .map((row) => ({ ...row, action: "move_card" as const }));

      // Later lines replace earlier ones. A card's wallet is either theirs or not, so it is in one list only.
      const latest = new Map([...deleted, ...moved].map(({ cardId, ...departure }) => [cardId, departure]));
      return [...latest.values()];
    },

    /** How many `action` rows the user has since `since` (ISO), across every card. */
    countSince(userId: string, action: AuditAction, since: string): number {
      return (
        dz
          .select({ n: count() })
          .from(audit)
          .where(and(eq(audit.userId, userId), eq(audit.action, action), gte(audit.at, since)))
          .get()?.n ?? 0
      );
    },
  };
}

export type AuditRepository = ReturnType<typeof auditRepository>;

/** The repository over the application database. Tests build their own with `auditRepository(db)`. */
export default lazy(getDb, auditRepository);
