// The one authorisation check (docs/spec.md §7.2). Every read or write of a
// wallet, card, entry or photo asks it first. A wallet that does not exist,
// was deleted, or is someone else's gets the same NotFoundError, so a refusal
// never confirms that an id is real.
import wallets from "../db/models/wallet/repo";
import type { Role } from "../domain/wallet";
import { ForbiddenError, NotFoundError } from "./core/errors";

/** `joinedAt` is from the latest time they joined: someone removed and invited again starts afresh. */
export type Membership = { walletId: string; role: Role; joinedAt: string };

/**
 * The user's membership of a live wallet. Throws NotFoundError when there is
 * none; with `role: "owner"`, throws ForbiddenError for a plain member (who
 * already knows the wallet exists).
 */
export function requireMember(userId: string, walletId: string, role?: Role): Membership {
  const found = wallets.membershipOf(walletId, userId);
  if (!found) throw new NotFoundError();
  if (role === "owner" && found.role !== "owner") throw new ForbiddenError("Only a wallet owner can do that");
  return { walletId, ...found };
}

/** Ids of every live wallet the user belongs to: what repositories scope card queries by. */
export function walletIdsOf(userId: string): string[] {
  return wallets.walletIdsOf(userId);
}
