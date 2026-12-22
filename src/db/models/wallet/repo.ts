import type { Database } from "bun:sqlite";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DeletedWalletView, MemberView, Role, WalletView } from "../../../domain/wallet";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { user } from "../auth/schema";
import { card } from "../card/schema";
import { nowIso } from "../columns";
import { wallet, walletMember } from "./schema";

export type WalletRow = { id: string; name: string; createdAt: string };

const live = isNull(wallet.deletedAt);

export function walletRepository(db: Database) {
  const dz = orm(db);

  function get(id: string): WalletRow | null {
    return (
      dz
        .select({ id: wallet.id, name: wallet.name, createdAt: wallet.createdAt })
        .from(wallet)
        .where(and(eq(wallet.id, id), live))
        .get() ?? null
    );
  }

  function members(walletId: string): MemberView[] {
    return dz
      .select({ userId: walletMember.userId, name: user.name, role: walletMember.role })
      .from(walletMember)
      .innerJoin(user, eq(user.id, walletMember.userId))
      .where(eq(walletMember.walletId, walletId))
      .orderBy(asc(user.name))
      .all();
  }

  /** The user's role in a live wallet and when they joined it, or null when the wallet is unknown, deleted, or not theirs. */
  function membershipOf(walletId: string, userId: string): { role: Role; joinedAt: string } | null {
    return (
      dz
        .select({ role: walletMember.role, joinedAt: walletMember.createdAt })
        .from(walletMember)
        .innerJoin(wallet, eq(wallet.id, walletMember.walletId))
        .where(and(eq(walletMember.walletId, walletId), eq(walletMember.userId, userId), live))
        .get() ?? null
    );
  }

  function addMember(walletId: string, userId: string, role: Role, now: Date = new Date()): boolean {
    const added = dz
      .insert(walletMember)
      .values({ walletId, userId, role, createdAt: nowIso(now) })
      .onConflictDoNothing()
      .returning()
      .all();
    return added.length > 0;
  }

  return {
    /** A live (not deleted) wallet, or null. */
    get,
    members,
    addMember,

    /** A new wallet with `ownerId` as its only member and owner. */
    create(name: string, ownerId: string, now: Date = new Date()): WalletRow {
      const id = crypto.randomUUID();
      db.transaction(() => {
        dz.insert(wallet)
          .values({ id, name, createdAt: nowIso(now) })
          .run();
        addMember(id, ownerId, "owner", now);
      })();
      return get(id)!;
    },

    /** False when the wallet is unknown or deleted. */
    rename(id: string, name: string): boolean {
      return (
        dz
          .update(wallet)
          .set({ name })
          .where(and(eq(wallet.id, id), live))
          .returning({ id: wallet.id })
          .all().length > 0
      );
    },

    /** Soft delete: the row stays so cards keep their wallet id; every lookup here but `deletedFor` skips it. */
    softDelete(id: string, now: Date = new Date()): boolean {
      return (
        dz
          .update(wallet)
          .set({ deletedAt: nowIso(now) })
          .where(and(eq(wallet.id, id), live))
          .returning({ id: wallet.id })
          .all().length > 0
      );
    },

    /** Undo a soft delete. Its members, roles and cards are as they were: nothing changes them in a deleted wallet. */
    restore(id: string): void {
      dz.update(wallet).set({ deletedAt: null }).where(eq(wallet.id, id)).run();
    },

    /** The deleted wallets the user was in when they were deleted, latest first, with their role then. The one lookup that sees a deleted wallet. */
    deletedFor(userId: string): (DeletedWalletView & { role: Role })[] {
      return dz
        .select({
          id: wallet.id,
          name: wallet.name,
          deletedAt: sql<string>`${wallet.deletedAt}`,
          cardCount: count(card.id),
          role: walletMember.role,
        })
        .from(walletMember)
        .innerJoin(wallet, eq(wallet.id, walletMember.walletId))
        .leftJoin(card, and(eq(card.walletId, wallet.id), isNull(card.deletedAt)))
        .where(and(eq(walletMember.userId, userId), isNotNull(wallet.deletedAt)))
        .groupBy(wallet.id)
        .orderBy(desc(wallet.deletedAt), asc(wallet.id))
        .all();
    },

    membershipOf,

    /** The user's role in a live wallet, or null as for `membershipOf`. */
    roleOf(walletId: string, userId: string): Role | null {
      return membershipOf(walletId, userId)?.role ?? null;
    },

    /** Ids of every live wallet the user belongs to. */
    walletIdsOf(userId: string): string[] {
      return dz
        .select({ id: walletMember.walletId })
        .from(walletMember)
        .innerJoin(wallet, eq(wallet.id, walletMember.walletId))
        .where(and(eq(walletMember.userId, userId), live))
        .all()
        .map((r) => r.id);
    },

    /** Every live wallet the user belongs to, by name, with their role and the members. */
    listFor(userId: string): WalletView[] {
      const mine = dz
        .select({ id: wallet.id, name: wallet.name, createdAt: wallet.createdAt, role: walletMember.role })
        .from(walletMember)
        .innerJoin(wallet, eq(wallet.id, walletMember.walletId))
        .where(and(eq(walletMember.userId, userId), live))
        .orderBy(asc(wallet.name))
        .all();
      if (mine.length === 0) return [];
      const everyone = dz
        .select({ walletId: walletMember.walletId, userId: walletMember.userId, name: user.name, role: walletMember.role })
        .from(walletMember)
        .innerJoin(user, eq(user.id, walletMember.userId))
        .where(
          inArray(
            walletMember.walletId,
            mine.map((w) => w.id)
          )
        )
        .orderBy(asc(user.name))
        .all();
      return mine.map((w) => ({
        ...w,
        members: everyone.filter((m) => m.walletId === w.id).map(({ userId, name, role }) => ({ userId, name, role })),
      }));
    },

    removeMember(walletId: string, userId: string): boolean {
      return (
        dz
          .delete(walletMember)
          .where(and(eq(walletMember.walletId, walletId), eq(walletMember.userId, userId)))
          .returning({ userId: walletMember.userId })
          .all().length > 0
      );
    },

    setRole(walletId: string, userId: string, role: Role): boolean {
      return (
        dz
          .update(walletMember)
          .set({ role })
          .where(and(eq(walletMember.walletId, walletId), eq(walletMember.userId, userId)))
          .returning({ userId: walletMember.userId })
          .all().length > 0
      );
    },

    ownerCount(walletId: string): number {
      return (
        dz
          .select({ n: count() })
          .from(walletMember)
          .where(and(eq(walletMember.walletId, walletId), eq(walletMember.role, "owner")))
          .get()?.n ?? 0
      );
    },
  };
}

export type WalletRepository = ReturnType<typeof walletRepository>;

/** The repository over the application database. Tests build their own with `walletRepository(db)`. */
export default lazy(getDb, walletRepository);
