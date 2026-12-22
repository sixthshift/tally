// The fresh passkey assertion that guards the few things a session alone
// must not do (docs/spec.md §7.3, §7.1): revealing a PIN, making a device
// link, removing a passkey, ending your other sessions. The server issues a challenge bound to one user
// and one purpose, and accepts it once, within five minutes, signed by one of
// that user's own passkeys. A challenge for one purpose can't be spent on
// another.
//
// A purpose is a string: `reveal:<cardId>`, `device-link:<userId>`,
// `delete-passkey:<passkeyId>`, `end-sessions:<userId>`. Its kind is the part before the first colon.
// Each user holds at most one pending challenge per kind: a newer one
// replaces the older, so no one can pile challenges up in memory by asking
// for a thousand card ids.
//
// Challenges are held in memory: Tally is one process in one container, and a
// restart only costs a pending check its prompt.
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  type PublicKeyCredentialRequestOptionsJSON,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import type { StoredPasskey } from "../../db/models/auth/repo";

export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** What a challenge may be spent on. */
export type StepUpPurpose = `reveal:${string}` | `device-link:${string}` | `delete-passkey:${string}` | `end-sessions:${string}`;

type Pending = { purpose: StepUpPurpose; challenge: string; expiresAt: number };

const pending = new Map<string, Pending>();

const kindOf = (purpose: StepUpPurpose) => purpose.slice(0, purpose.indexOf(":"));
const keyOf = (userId: string, purpose: StepUpPurpose) => `${userId}\n${kindOf(purpose)}`;

function prune(now: number): void {
  for (const [key, entry] of pending) if (entry.expiresAt <= now) pending.delete(key);
}

/** How many challenges are waiting, across everyone. For tests of the cap. */
export function pendingStepUps(): number {
  return pending.size;
}

/** Assertion options for `purpose`, limited to the user's own passkeys. Replaces any pending challenge of the same kind. */
export async function beginStepUp(
  userId: string,
  purpose: StepUpPurpose,
  passkeys: StoredPasskey[],
  rpID: string,
  now: number = Date.now()
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  prune(now);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    timeout: CHALLENGE_TTL_MS,
    allowCredentials: passkeys.map((p) => ({ id: p.credentialId, transports: p.transports as never })),
  });
  pending.set(keyOf(userId, purpose), { purpose, challenge: options.challenge, expiresAt: now + CHALLENGE_TTL_MS });
  return options;
}

/**
 * Check an assertion against the challenge issued for this user and purpose.
 * Any challenge of the same kind is used up whatever the outcome. Returns the
 * passkey that signed and its new signature counter, or null when anything
 * does not hold: no live challenge, one issued for another purpose, a
 * credential that is not this user's, a bad signature, no user verification.
 */
export async function verifyStepUp(
  userId: string,
  purpose: StepUpPurpose,
  response: AuthenticationResponseJSON,
  passkeys: StoredPasskey[],
  expected: { origin: string; rpID: string },
  now: number = Date.now()
): Promise<{ passkeyId: string; newCounter: number } | null> {
  const key = keyOf(userId, purpose);
  const entry = pending.get(key);
  pending.delete(key);
  if (!entry || entry.purpose !== purpose || entry.expiresAt <= now) return null;
  const credential = passkeys.find((p) => p.credentialId === response.id);
  if (!credential) return null;
  try {
    const result = await verifyAuthenticationResponse({
      response,
      expectedChallenge: entry.challenge,
      expectedOrigin: expected.origin,
      expectedRPID: expected.rpID,
      requireUserVerification: true,
      credential: {
        id: credential.credentialId,
        publicKey: new Uint8Array(Buffer.from(credential.publicKey, "base64")),
        counter: credential.counter,
        transports: credential.transports as never,
      },
    });
    return result.verified ? { passkeyId: credential.id, newCounter: result.authenticationInfo.newCounter } : null;
  } catch {
    // A malformed or forged response throws; to the caller it is simply not verified.
    return null;
  }
}
