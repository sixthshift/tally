// Turning a setup, invite or device link into an account, a membership or a
// new passkey (docs/spec.md §3.1, §3.7). Every account is made here, and only
// once a passkey has been verified for it: Better Auth's passkey plugin calls
// `check` before it issues a registration challenge and `register` after it
// verifies the response (src/server/auth/auth.ts). A signed-in person joining
// a wallet goes through `join` instead.
import type { Database } from "bun:sqlite";
import { authRepository } from "../../db/models/auth/repo";
import { type InviteRow, inviteRepository } from "../../db/models/invite/repo";
import { walletRepository } from "../../db/models/wallet/repo";
import { FIRST_WALLET_NAME } from "../../domain/wallet";
import { hashToken } from "./tokens";

/** What a live link leads to. */
export type RedeemTarget =
  | { kind: "setup" }
  | { kind: "wallet"; walletId: string; walletName: string; inviterName: string }
  | { kind: "device"; userId: string; userName: string };

export function redemption(db: Database) {
  const users = authRepository(db);
  const wallets = walletRepository(db);
  const invites = inviteRepository(db);

  function resolve(token: string, now: Date): { invite: InviteRow; target: RedeemTarget } | null {
    if (!token) return null;
    const invite = invites.redeemable(hashToken(token), now);
    if (!invite) return null;
    switch (invite.kind) {
      case "setup":
        return users.countUsers() === 0 ? { invite, target: { kind: "setup" } } : null;
      case "wallet": {
        const wallet = invite.walletId ? wallets.get(invite.walletId) : null;
        const inviter = invite.createdBy ? users.getUser(invite.createdBy) : null;
        // An invite speaks for the owner who made it: once they are removed, leave, or are made a member, it is dead.
        if (!wallet || !inviter || wallets.roleOf(wallet.id, inviter.id) !== "owner") return null;
        return { invite, target: { kind: "wallet", walletId: wallet.id, walletName: wallet.name, inviterName: inviter.name } };
      }
      case "device": {
        const person = invite.userId ? users.getUser(invite.userId) : null;
        return person ? { invite, target: { kind: "device", userId: person.id, userName: person.name } } : null;
      }
    }
  }

  return {
    /** Where a token leads, or null when the link is dead. Uses nothing up. */
    check(token: string, now: Date = new Date()): RedeemTarget | null {
      return resolve(token, now)?.target ?? null;
    },

    /**
     * Use the link for a passkey just verified for `person`, in one
     * transaction: a setup link makes them the admin and owner of a new
     * "Home" wallet; an invite makes them a member; a device link must name
     * them. Returns the id the passkey belongs to, or null when the link is
     * dead or does not fit (an invite for someone who already has an account,
     * a device link for someone else).
     */
    register(token: string, person: { id: string; name: string }, now: Date = new Date()): string | null {
      return db
        .transaction((): string | null => {
          const found = resolve(token, now);
          if (!found) return null;
          const { invite, target } = found;
          if (target.kind === "device") {
            if (person.id !== target.userId) return null;
          } else {
            if (users.getUser(person.id)) return null;
            users.createUser({ id: person.id, name: person.name, isAdmin: target.kind === "setup" }, now);
            if (target.kind === "setup") wallets.create(FIRST_WALLET_NAME, person.id, now);
            else wallets.addMember(target.walletId, person.id, "member", now);
          }
          if (!invites.markUsed(invite.id, person.id, now)) throw new Error("Link used twice in one transaction");
          return person.id;
        })
        .immediate();
    },

    /**
     * A signed-in person opens a wallet invite: they join, and the link is
     * used up. Someone already in the wallet leaves it unused, for whoever
     * it was really meant for. Whoever used this link gets the same answer
     * again while they're still in the wallet, and nothing changes: the first
     * reply may have been lost. Null when the link is dead or not an invite.
     */
    join(token: string, userId: string, now: Date = new Date()): { walletId: string } | null {
      return db
        .transaction((): { walletId: string } | null => {
          const found = resolve(token, now);
          if (!found) {
            const walletId = invites.usedBy(hashToken(token), userId)?.walletId;
            return walletId && wallets.roleOf(walletId, userId) ? { walletId } : null;
          }
          if (found.target.kind !== "wallet") return null;
          const { walletId } = found.target;
          if (wallets.roleOf(walletId, userId)) return { walletId };
          wallets.addMember(walletId, userId, "member", now);
          invites.markUsed(found.invite.id, userId, now);
          return { walletId };
        })
        .immediate();
    },
  };
}

export type Redemption = ReturnType<typeof redemption>;
