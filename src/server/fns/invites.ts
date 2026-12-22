// Wallet invites and device links (docs/spec.md §3.7, §8). The link's token
// is returned once, inside its URL; only its hash is stored.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import users from "../../db/models/auth/repo";
import invites from "../../db/models/invite/repo";
import wallets from "../../db/models/wallet/repo";
import { issueLink, type LinkView } from "../auth/issueLink";
import { Assertion, hasPasskey, requireCheck } from "../auth/passkeyCheck";
import { redemption } from "../auth/redeem";
import { requireUser } from "../auth/session";
import { requireMember } from "../authz";
import { publicUrl } from "../core/config";
import { getDb } from "../core/db";
import { NotFoundError, TooManyRequestsError } from "../core/errors";

/** A wallet invite not yet used, as its owners see it in Settings: never the token, which only its URL ever held. */
export type OutstandingInvite = { id: string; expiresAt: string; createdByName: string };

/** Someone on the instance, as the admin's People list shows them. */
export type PersonView = { id: string; name: string; isAdmin: boolean; createdAt: string };

/** Joining by invite while signed in is a redemption route too, so it is limited like /api/auth/* (§7.1). */
export const JOIN_LIMIT = { windowMs: 60 * 1000, max: 10 };

/** A single-use link into the wallet, valid for 48 hours. Owners only. */
export const createInvite = createServerFn({ method: "POST" })
  .validator(z.object({ walletId: z.uuid() }))
  .handler(async ({ data }): Promise<LinkView> => {
    const me = await requireUser();
    requireMember(me.id, data.walletId, "owner");
    return issueLink(getDb(), { walletId: data.walletId }, me.id, publicUrl());
  });

/**
 * A single-use link that adds a passkey on another device, valid for 15
 * minutes. For yourself, or (admin only) for anyone who has lost every device.
 * Someone else's id from a non-admin is refused like an unknown id.
 *
 * A device link is a new way into the account, so a session alone can't make
 * one: it takes a fresh check with one of the caller's own passkeys, issued
 * by `beginPasskeyCheck` for this target (`device-link:<userId>`). Otherwise a
 * stolen cookie mints a link, registers the thief's passkey, and outlives
 * the session.
 */
export const createDeviceLink = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.uuid().optional(), assertion: Assertion.optional() }))
  .handler(async ({ data }): Promise<LinkView> => {
    const me = await requireUser();
    const userId = data.userId ?? me.id;
    if (userId !== me.id && (!me.isAdmin || !users.getUser(userId))) throw new NotFoundError();
    if (hasPasskey(me.id)) await requireCheck(me, `device-link:${userId}`, data.assertion);
    return issueLink(getDb(), { userId }, me.id, publicUrl());
  });

/**
 * Cancel a link before it is used. A wallet invite is its wallet's owners'
 * to revoke; a device link, its creator's or its subject's. Revoking a link
 * that is already used or expired succeeds and changes nothing.
 */
export const revokeInvite = createServerFn({ method: "POST" })
  .validator(z.object({ inviteId: z.uuid() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    const invite = invites.get(data.inviteId);
    if (!invite || invite.kind === "setup") throw new NotFoundError();
    if (invite.kind === "wallet") requireMember(me.id, invite.walletId!, "owner");
    else if (invite.userId !== me.id && invite.createdBy !== me.id) throw new NotFoundError();
    invites.expire(invite.id);
    return { ok: true as const };
  });

/** A wallet's invites still waiting to be used, soonest to expire first (§3.8). Owners only. */
export const listInvites = createServerFn({ method: "POST" })
  .validator(z.object({ walletId: z.uuid() }))
  .handler(async ({ data }): Promise<OutstandingInvite[]> => {
    const me = await requireUser();
    requireMember(me.id, data.walletId, "owner");
    const names = new Map(users.listUsers().map((user) => [user.id, user.name]));
    // Invites whose maker is no longer an owner are dead (src/server/auth/redeem.ts), so not outstanding.
    const live = invites.outstandingFor(data.walletId).filter((row) => row.createdBy !== null && wallets.roleOf(data.walletId, row.createdBy) === "owner");
    return live.map((row) => ({
      id: row.id,
      expiresAt: row.expiresAt,
      createdByName: (row.createdBy && names.get(row.createdBy)) || "Someone",
    }));
  });

/**
 * Everyone on the instance, by name: the admin's People list (§3.7, §3.8),
 * from which a device link can be issued for someone who lost every device.
 * Anyone else is refused as if there were nothing here.
 */
export const listPeople = createServerFn({ method: "GET" }).handler(async (): Promise<PersonView[]> => {
  const me = await requireUser();
  if (!me.isAdmin) throw new NotFoundError();
  return users.listUsers();
});

/** Open a wallet invite while signed in: you join the wallet (§3.7). */
export const acceptInvite = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(1).max(200) }))
  .handler(async ({ data }): Promise<{ walletId: string }> => {
    const me = await requireUser();
    if (!users.hitRateLimit(`tally:join:${me.id}`, JOIN_LIMIT)) throw new TooManyRequestsError();
    const joined = redemption(getDb()).join(data.token, me.id);
    if (!joined) throw new NotFoundError();
    return joined;
  });
