// The server half of a passkey check (./stepUp.ts), as the server functions
// use it: issue a challenge for a purpose, then demand a matching assertion.
// Revealing a PIN, making a device link, removing a passkey and ending your
// other sessions all go through here, so a stolen session cookie alone can do none of them (docs/spec.md §7.1).
import type { AuthenticationResponseJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import { z } from "zod";
import users from "../../db/models/auth/repo";
import { publicUrl } from "../core/config";
import { HttpError } from "../core/errors";
import type { SessionUser } from "./session";
import { beginStepUp, type StepUpPurpose, verifyStepUp } from "./stepUp";

export const FAILED_CHECK = "That passkey check didn't work. Try again.";

// The browser's assertion, as @simplewebauthn/browser returns it. Checked for
// shape here; the signature is what proves it.
export const Assertion = z.looseObject({
  id: z.string().min(1),
  rawId: z.string().min(1),
  type: z.literal("public-key"),
  response: z.looseObject({ clientDataJSON: z.string(), authenticatorData: z.string(), signature: z.string(), userHandle: z.string().optional() }),
  clientExtensionResults: z.record(z.string(), z.unknown()).default({}),
});

export type AssertionInput = z.infer<typeof Assertion>;

/** Assertion options for `purpose`, from `me`'s own passkeys. */
export function beginCheck(me: SessionUser, purpose: StepUpPurpose): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return beginStepUp(me.id, purpose, users.passkeysOf(me.id), publicUrl().hostname);
}

/**
 * Throw 403 unless `assertion` answers the challenge issued to `me` for
 * `purpose`. On success the passkey's signature counter moves on.
 */
export async function requireCheck(me: SessionUser, purpose: StepUpPurpose, assertion: AssertionInput | undefined): Promise<void> {
  if (assertion === undefined) throw new HttpError(403, "Confirm with your passkey first.");
  const origin = publicUrl();
  const verified = await verifyStepUp(me.id, purpose, assertion as unknown as AuthenticationResponseJSON, users.passkeysOf(me.id), {
    origin: origin.origin,
    rpID: origin.hostname,
  });
  if (!verified) throw new HttpError(403, FAILED_CHECK);
  users.setPasskeyCounter(verified.passkeyId, verified.newCounter);
}

/**
 * Whether `userId` must pass a check before a guarded action. Everyone who
 * signed up has a passkey; the only people without one are made directly in
 * the database, by tests. Someone with no passkey has nothing to check with,
 * and a session for them is all the proof there can be.
 */
export function hasPasskey(userId: string): boolean {
  return users.passkeysOf(userId).length > 0;
}
