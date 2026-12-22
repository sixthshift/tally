// People and wallets made directly through the repositories, for tests that
// need someone signed in without running a passkey ceremony.
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import walletRepo from "../../src/db/models/wallet/repo";
import { hashToken, newToken } from "../../src/server/auth/tokens";
import { sessionCookie } from "./server";
import { CookieJar, registerThroughLink, SoftAuthenticator } from "./webauthn";

export type Person = { id: string; name: string; cookie: string; walletId: string };

/** A user with a wallet of their own (as owner) and a live session. */
export async function person(name: string, options: { isAdmin?: boolean; walletName?: string } = {}): Promise<Person> {
  const user = authRepo.createUser({ id: crypto.randomUUID(), name, isAdmin: options.isAdmin });
  const wallet = walletRepo.create(options.walletName ?? `${name}'s wallet`, user.id);
  return { id: user.id, name, cookie: await sessionCookie(user.id), walletId: wallet.id };
}

/**
 * Add a real passkey to `userId` on `authenticator` (a new one when not
 * given), through a device link made directly in the database. The ceremony
 * runs through /api/auth as a browser's would.
 */
export async function addPasskey(userId: string, authenticator: SoftAuthenticator = new SoftAuthenticator()): Promise<SoftAuthenticator> {
  const token = newToken();
  inviteRepo.create({ kind: "device", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000), userId, createdBy: userId });
  const result = await registerThroughLink(new CookieJar(), authenticator, token);
  if (result.status !== 200) throw new Error(`registration failed: ${JSON.stringify(result.body)}`);
  return authenticator;
}

/** `person`, with one real passkey on a software authenticator. */
export async function personWithPasskey(name: string, options: { isAdmin?: boolean; walletName?: string } = {}) {
  const someone = await person(name, options);
  return { ...someone, authenticator: await addPasskey(someone.id) };
}
