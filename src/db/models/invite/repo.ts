import type { Database } from "bun:sqlite";
import { and, asc, eq, gt, isNull, or } from "drizzle-orm";
import { lazy } from "../../../lib/lazy";
import { getDb } from "../../../server/core/db";
import { orm } from "../../connection/client";
import { nowIso } from "../columns";
import { invite } from "./schema";

export type InviteKind = "wallet" | "device" | "setup";

export type InviteRow = {
  id: string;
  kind: InviteKind;
  walletId: string | null;
  userId: string | null;
  createdBy: string | null;
  expiresAt: string;
  usedAt: string | null;
  usedBy: string | null;
};

/** What a new link is for. The repository takes the token's hash; it never sees the token. */
export type NewInvite =
  | { kind: "setup"; tokenHash: string; expiresAt: Date }
  | { kind: "wallet"; tokenHash: string; expiresAt: Date; walletId: string; createdBy: string }
  | { kind: "device"; tokenHash: string; expiresAt: Date; userId: string; createdBy: string };

const columns = {
  id: invite.id,
  kind: invite.kind,
  walletId: invite.walletId,
  userId: invite.userId,
  createdBy: invite.createdBy,
  expiresAt: invite.expiresAt,
  usedAt: invite.usedAt,
  usedBy: invite.usedBy,
};

export function inviteRepository(db: Database) {
  const dz = orm(db);

  function get(id: string): InviteRow | null {
    return dz.select(columns).from(invite).where(eq(invite.id, id)).get() ?? null;
  }

  return {
    get,

    create(input: NewInvite): InviteRow {
      const id = crypto.randomUUID();
      dz.insert(invite)
        .values({
          id,
          kind: input.kind,
          tokenHash: input.tokenHash,
          walletId: input.kind === "wallet" ? input.walletId : null,
          userId: input.kind === "device" ? input.userId : null,
          createdBy: input.kind === "setup" ? null : input.createdBy,
          expiresAt: nowIso(input.expiresAt),
        })
        .run();
      return get(id)!;
    },

    /** The link with this token hash if it is unused and unexpired at `now`, else null. */
    redeemable(tokenHash: string, now: Date = new Date()): InviteRow | null {
      return (
        dz
          .select(columns)
          .from(invite)
          .where(and(eq(invite.tokenHash, tokenHash), isNull(invite.usedAt), gt(invite.expiresAt, nowIso(now))))
          .get() ?? null
      );
    },

    /** The wallet invite with this token hash if `userId` is who used it, else null. */
    usedBy(tokenHash: string, userId: string): InviteRow | null {
      return (
        dz
          .select(columns)
          .from(invite)
          .where(and(eq(invite.tokenHash, tokenHash), eq(invite.kind, "wallet"), eq(invite.usedBy, userId)))
          .get() ?? null
      );
    },

    /** Mark used, once: false when it was already used, so two redemptions cannot both win. */
    markUsed(id: string, usedBy: string, now: Date = new Date()): boolean {
      return (
        dz
          .update(invite)
          .set({ usedAt: nowIso(now), usedBy })
          .where(and(eq(invite.id, id), isNull(invite.usedAt)))
          .returning({ id: invite.id })
          .all().length > 0
      );
    },

    /** Revoke by expiring it now; the row stays as a record. False when it was already used or expired. */
    expire(id: string, now: Date = new Date()): boolean {
      return (
        dz
          .update(invite)
          .set({ expiresAt: nowIso(now) })
          .where(and(eq(invite.id, id), isNull(invite.usedAt), gt(invite.expiresAt, nowIso(now))))
          .returning({ id: invite.id })
          .all().length > 0
      );
    },

    /** Expire every unused device link `userId` made, or that would let someone in as them. */
    expireDeviceLinksOf(userId: string, now: Date = new Date()): void {
      dz.update(invite)
        .set({ expiresAt: nowIso(now) })
        .where(
          and(eq(invite.kind, "device"), or(eq(invite.createdBy, userId), eq(invite.userId, userId)), isNull(invite.usedAt), gt(invite.expiresAt, nowIso(now)))
        )
        .run();
    },

    /** Expire every unused invite into a wallet. */
    expireWalletInvites(walletId: string, now: Date = new Date()): void {
      dz.update(invite)
        .set({ expiresAt: nowIso(now) })
        .where(and(eq(invite.walletId, walletId), isNull(invite.usedAt), gt(invite.expiresAt, nowIso(now))))
        .run();
    },

    /** A wallet's invites still waiting to be used, soonest to expire first. */
    outstandingFor(walletId: string, now: Date = new Date()): InviteRow[] {
      return dz
        .select(columns)
        .from(invite)
        .where(and(eq(invite.walletId, walletId), isNull(invite.usedAt), gt(invite.expiresAt, nowIso(now))))
        .orderBy(asc(invite.expiresAt))
        .all();
    },

    /** Forget every setup link not yet used: each boot without users issues a fresh one. */
    deleteUnusedSetup(): void {
      dz.delete(invite)
        .where(and(eq(invite.kind, "setup"), isNull(invite.usedAt)))
        .run();
    },
  };
}

export type InviteRepository = ReturnType<typeof inviteRepository>;

/** The repository over the application database. Tests build their own with `inviteRepository(db)`. */
export default lazy(getDb, inviteRepository);
