// How every card, entry and photo access finds its card (docs/spec.md §7.2):
// the repository scopes by the user's wallets, then `requireMember` confirms.
// Unknown, deleted and someone else's cards all end in the same NotFoundError,
// except where `restorableState` lets a member restore a deleted one, or
// `cardState` lets them log to it. Who may restore a deleted wallet is here
// too, by the same rule narrowed to its owners.
import cards, { type CardRow, type DeletedCardRow } from "../../db/models/card/repo";
import wallets from "../../db/models/wallet/repo";
import type { DeletedWalletView } from "../../domain/wallet";
import { type Membership, requireMember, walletIdsOf } from "../authz";
import { NotFoundError } from "../core/errors";

/** The live card `cardId` if the user is a member of its wallet, or null. */
export function visibleCard(userId: string, cardId: string): CardRow | null {
  const row = cards.get(cardId, walletIdsOf(userId));
  if (!row) return null;
  requireMember(userId, row.walletId);
  return row;
}

/** Where a card is and the user's membership of that wallet, live or deleted, or null when there is no such card or it isn't in one of their wallets. */
function locate(userId: string, cardId: string) {
  const found = cards.locate(cardId, walletIdsOf(userId));
  return found && { ...found, member: requireMember(userId, found.walletId) };
}

/**
 * Whether a card in one of the user's wallets is live or deleted, or null when
 * there is no such card, or it isn't in one. A card whose wallet is deleted
 * counts as deleted, for whoever was in that wallet then. For adding entries to
 * it. It says nothing else about the card, so nothing about a deleted one can
 * be read through it.
 */
export function cardState(userId: string, cardId: string): "live" | "deleted" | null {
  const found = locate(userId, cardId);
  if (found) return found.deletedAt === null ? "live" : "deleted";
  const deletedWalletIds = wallets.deletedFor(userId).map((wallet) => wallet.id);
  return cards.locate(cardId, deletedWalletIds) && "deleted";
}

/**
 * Whether a member may see and restore a card deleted at `deletedAt`: they had
 * joined by then. What was deleted before someone was invited was never shared
 * with them, and becoming an owner later doesn't change that. Pure.
 */
function mayRestore(member: Membership, deletedAt: string): boolean {
  return member.joinedAt <= deletedAt;
}

/** `cardState`, for restoring: a deleted card the user may not restore is null, as if it didn't exist. */
export function restorableState(userId: string, cardId: string): "live" | "deleted" | null {
  const found = locate(userId, cardId);
  if (!found) return null;
  if (found.deletedAt === null) return "live";
  return mayRestore(found.member, found.deletedAt) ? "deleted" : null;
}

/** Every deleted card the user may restore, latest first. */
export function restorableCards(userId: string): DeletedCardRow[] {
  const members = new Map(walletIdsOf(userId).map((id) => [id, requireMember(userId, id)]));
  return cards.listDeletedIn([...members.keys()]).filter((row) => mayRestore(members.get(row.walletId)!, row.deletedAt));
}

/**
 * Every deleted wallet the user may restore, latest first: those they owned when
 * it was deleted. Nobody can join, leave or change role in a deleted wallet, so
 * its member rows still say who that was.
 */
export function restorableWallets(userId: string): DeletedWalletView[] {
  return wallets
    .deletedFor(userId)
    .filter((wallet) => wallet.role === "owner")
    .map(({ role: _, ...view }) => view);
}

/** `restorableState`, for a wallet: null unless the user owns it, or did when it was deleted. */
export function restorableWalletState(userId: string, walletId: string): "live" | "deleted" | null {
  if (wallets.roleOf(walletId, userId) === "owner") return "live";
  return restorableWallets(userId).some((wallet) => wallet.id === walletId) ? "deleted" : null;
}

/** `visibleCard`, or throws NotFoundError. */
export function requireCard(userId: string, cardId: string): CardRow {
  const row = visibleCard(userId, cardId);
  if (!row) throw new NotFoundError();
  return row;
}
