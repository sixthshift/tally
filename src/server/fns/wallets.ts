// Wallets and their members (docs/spec.md §3.7, §3.8, §8). Online-only writes.
import { createServerFn } from "@tanstack/react-start";
import invites from "../../db/models/invite/repo";
import wallets from "../../db/models/wallet/repo";
import { CreateWalletInput, type DeletedWalletView, MemberInput, RenameWalletInput, SetRoleInput, WalletIdInput, type WalletView } from "../../domain/wallet";
import { requireUser } from "../auth/session";
import { requireMember } from "../authz";
import { restorableWalletState, restorableWallets } from "../cards/access";
import { getDb } from "../core/db";
import { ConflictError, NotFoundError } from "../core/errors";

const LAST_OWNER = "A wallet needs an owner. Make someone else an owner first, or delete the wallet.";

function viewOf(walletId: string, userId: string): WalletView {
  const view = wallets.listFor(userId).find((w) => w.id === walletId);
  if (!view) throw new NotFoundError();
  return view;
}

/** Whether taking the owner role away from `userId` would leave the wallet with none. */
function isLastOwner(walletId: string, userId: string): boolean {
  return wallets.roleOf(walletId, userId) === "owner" && wallets.ownerCount(walletId) <= 1;
}

export const createWallet = createServerFn({ method: "POST" })
  .validator(CreateWalletInput)
  .handler(async ({ data }): Promise<WalletView> => {
    const me = await requireUser();
    const wallet = wallets.create(data.name, me.id);
    return viewOf(wallet.id, me.id);
  });

export const renameWallet = createServerFn({ method: "POST" })
  .validator(RenameWalletInput)
  .handler(async ({ data }): Promise<WalletView> => {
    const me = await requireUser();
    requireMember(me.id, data.walletId, "owner");
    wallets.rename(data.walletId, data.name);
    return viewOf(data.walletId, me.id);
  });

/** Soft delete. Its cards go with it: every card lookup goes through membership of a live wallet. */
export const deleteWallet = createServerFn({ method: "POST" })
  .validator(WalletIdInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    requireMember(me.id, data.walletId, "owner");
    wallets.softDelete(data.walletId);
    return { ok: true as const };
  });

/** Every deleted wallet you may restore, latest first. */
export const listDeletedWallets = createServerFn({ method: "GET" }).handler(async (): Promise<DeletedWalletView[]> => {
  const me = await requireUser();
  return restorableWallets(me.id);
});

/** Undo a delete, however long ago, for anyone `restorableWallets` shows it to. Invites from before it stay dead. A wallet that is already back is a success, and nothing changes. */
export const restoreWallet = createServerFn({ method: "POST" })
  .validator(WalletIdInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    getDb()
      .transaction(() => {
        const state = restorableWalletState(me.id, data.walletId);
        if (state === null) throw new NotFoundError();
        if (state === "live") return;
        wallets.restore(data.walletId);
        invites.expireWalletInvites(data.walletId);
      })
      .immediate();
    return { ok: true as const };
  });

/**
 * An owner removes someone. The wallet's unused invites die with it, whoever
 * made them: the person removed may hold one. Removing yourself is leaving, so
 * it follows the same last-owner rule and leaves the invites alone.
 */
export const removeMember = createServerFn({ method: "POST" })
  .validator(MemberInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    getDb()
      .transaction(() => {
        requireMember(me.id, data.walletId, "owner");
        if (!wallets.roleOf(data.walletId, data.userId)) throw new NotFoundError();
        if (isLastOwner(data.walletId, data.userId)) throw new ConflictError(LAST_OWNER);
        wallets.removeMember(data.walletId, data.userId);
        if (data.userId !== me.id) invites.expireWalletInvites(data.walletId);
      })
      .immediate();
    return { ok: true as const };
  });

export const setRole = createServerFn({ method: "POST" })
  .validator(SetRoleInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    requireMember(me.id, data.walletId, "owner");
    if (!wallets.roleOf(data.walletId, data.userId)) throw new NotFoundError();
    if (data.role === "member" && isLastOwner(data.walletId, data.userId)) throw new ConflictError(LAST_OWNER);
    wallets.setRole(data.walletId, data.userId, data.role);
    return { ok: true as const };
  });

/** The last owner can't leave (§3.7): they promote someone or delete the wallet first. */
export const leaveWallet = createServerFn({ method: "POST" })
  .validator(WalletIdInput)
  .handler(async ({ data }) => {
    const me = await requireUser();
    requireMember(me.id, data.walletId);
    if (isLastOwner(data.walletId, me.id)) throw new ConflictError(LAST_OWNER);
    wallets.removeMember(data.walletId, me.id);
    return { ok: true as const };
  });
