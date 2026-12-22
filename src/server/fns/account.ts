// Your own account (docs/spec.md §3.8, §7.1): your name, your passkeys, and
// the passkey check that guards removing one, making a device link or ending
// your other sessions. These replace Better Auth's own /update-user and passkey-management endpoints,
// which src/routes/api/auth.ts no longer lets through: those trusted the
// session alone, and took any name of any length.
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import users from "../../db/models/auth/repo";
import { Name } from "../../domain/wallet";
import { Assertion, beginCheck, hasPasskey, requireCheck } from "../auth/passkeyCheck";
import { currentSessionId, requireUser } from "../auth/session";
import { ConflictError, NotFoundError } from "../core/errors";

/** One of your passkeys, as Settings › Devices lists it. */
export type PasskeyView = { id: string; name: string; createdAt: string };

const PasskeyId = z.string().min(1).max(200);

export const ONLY_PASSKEY = "That's your only passkey, so removing it would lock you out. Add a device first.";

/** Your passkeys, oldest first. */
export const listPasskeys = createServerFn({ method: "GET" }).handler(async (): Promise<PasskeyView[]> => {
  const me = await requireUser();
  return users.passkeysOf(me.id).map((p) => ({ id: p.id, name: p.name || "Passkey", createdAt: p.createdAt ?? new Date(0).toISOString() }));
});

/**
 * Assertion options for a guarded action: making a device link (for
 * yourself, or as admin for someone else), removing one of your passkeys, or
 * ending your other sessions.
 * Null when you have no passkey to check with (see `hasPasskey`). Issued
 * without looking the target up; the action itself decides.
 */
export const beginPasskeyCheck = createServerFn({ method: "POST" })
  .validator(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("device-link"), userId: z.uuid().optional() }),
      z.object({ action: z.literal("delete-passkey"), passkeyId: PasskeyId }),
      z.object({ action: z.literal("end-sessions") }),
    ])
  )
  .handler(async ({ data }): Promise<PublicKeyCredentialRequestOptionsJSON | null> => {
    const me = await requireUser();
    if (!hasPasskey(me.id)) return null;
    switch (data.action) {
      case "device-link":
        return beginCheck(me, `device-link:${data.userId ?? me.id}`);
      case "delete-passkey":
        return beginCheck(me, `delete-passkey:${data.passkeyId}`);
      case "end-sessions":
        return beginCheck(me, `end-sessions:${me.id}`);
    }
  });

/** Rename one of your passkeys. Not guarded by a check: a name opens nothing. */
export const renamePasskey = createServerFn({ method: "POST" })
  .validator(z.object({ passkeyId: PasskeyId, name: Name }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (!users.renamePasskey(me.id, data.passkeyId, data.name)) throw new NotFoundError();
    return { ok: true as const };
  });

/**
 * Remove one of your passkeys, after a fresh check with any of them, and end
 * all your sessions but this one: a lost phone's passkey going would otherwise
 * leave the phone signed in. The server doesn't know which session came from
 * which passkey, so it can't end that phone's alone. Someone
 * else's passkey is refused like one that does not exist, and your only
 * passkey can't be removed (§3.8).
 */
export const deletePasskey = createServerFn({ method: "POST" })
  .validator(z.object({ passkeyId: PasskeyId, assertion: Assertion.optional() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    const mine = users.passkeysOf(me.id);
    if (!mine.some((p) => p.id === data.passkeyId)) throw new NotFoundError();
    if (mine.length < 2) throw new ConflictError(ONLY_PASSKEY);
    await requireCheck(me, `delete-passkey:${data.passkeyId}`, data.assertion);
    users.deletePasskey(me.id, data.passkeyId, await currentSessionId());
    return { ok: true as const };
  });

/** Sign out your other devices: end all your sessions but this one, after a fresh passkey check. */
export const endOtherSessions = createServerFn({ method: "POST" })
  .validator(z.object({ assertion: Assertion.optional() }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    if (hasPasskey(me.id)) await requireCheck(me, `end-sessions:${me.id}`, data.assertion);
    users.endOtherSessions(me.id, await currentSessionId());
    return { ok: true as const };
  });

/** Change your own name: trimmed, 1 to 80 characters, like every name. */
export const renameMe = createServerFn({ method: "POST" })
  .validator(z.object({ name: Name }))
  .handler(async ({ data }) => {
    const me = await requireUser();
    users.renameUser(me.id, data.name);
    return { ok: true as const };
  });
