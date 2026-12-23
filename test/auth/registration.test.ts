// Accounts are born only through a link, by registering a passkey with
// Better Auth's plugin (docs/spec.md §3.1, §3.7, §7.1). These run the real
// ceremony through /api/auth with a software authenticator.
import { expect, test } from "vitest";
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import walletRepo from "../../src/db/models/wallet/repo";
import { DEAD_LINK } from "../../src/domain/auth";
import { sessionUser } from "../../src/server/auth/session";
import { prepareSetup } from "../../src/server/auth/setup";
import { hashToken, newToken } from "../../src/server/auth/tokens";
import { getDb } from "../../src/server/core/db";
import { removeMember } from "../../src/server/fns/wallets";
import { person, personWithPasskey } from "../helpers/people";
import { asUser, useTempDataDir } from "../helpers/server";
import { authRequest, CookieJar, ORIGIN, registerThroughLink, SoftAuthenticator, signInWithPasskey } from "../helpers/webauthn";

useTempDataDir();

const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;

function walletInvite(walletId: string, createdBy: string, expiresInMs = 60_000) {
  const token = newToken();
  inviteRepo.create({ kind: "wallet", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + expiresInMs), walletId, createdBy });
  return token;
}

test("setup: the token makes the first person admin and owner of Home, signed in", async () => {
  const url = prepareSetup(getDb(), { origin: new URL(ORIGIN) })!;
  const jar = new CookieJar();
  const result = await registerThroughLink(jar, new SoftAuthenticator(), tokenOf(url), "Ann");
  expect(result.status).toBe(200);
  const me = await sessionUser(new Headers({ cookie: jar.header() }));
  expect(me).toEqual({ id: expect.any(String), name: "Ann", isAdmin: true });
  expect(walletRepo.listFor(me!.id)).toMatchObject([{ name: "Home", role: "owner" }]);
  expect(authRepo.passkeysOf(me!.id)).toHaveLength(1);
});

test("setup: the token works once", async () => {
  const token = tokenOf(prepareSetup(getDb(), { origin: new URL(ORIGIN) })!);
  expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Ann")).status).toBe(200);
  const again = await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Mallory");
  expect(again).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
  expect(authRepo.countUsers()).toBe(1);
});

test("setup: a setup token is dead once anyone has an account, even unused", async () => {
  const token = tokenOf(prepareSetup(getDb(), { origin: new URL(ORIGIN) })!);
  await person("Ann");
  const result = await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Mallory");
  expect(result).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
});

test("setup: a token used up between challenge and verification makes no second account", async () => {
  const token = tokenOf(prepareSetup(getDb(), { origin: new URL(ORIGIN) })!);
  // Two devices open the link; both get a challenge before either finishes.
  const headers = { "x-tally-redeem": token };
  const [a, b] = [new CookieJar(), new CookieJar()];
  const [authA, authB] = [new SoftAuthenticator(), new SoftAuthenticator()];
  const optionsA = await authRequest(a, "GET", "/passkey/generate-register-options", { headers, query: { context: "Ann" } });
  const optionsB = await authRequest(b, "GET", "/passkey/generate-register-options", { headers, query: { context: "Bob" } });
  expect(
    (await authRequest(a, "POST", "/passkey/verify-registration", { headers, body: { response: authA.register(optionsA.body), createSession: true } })).status
  ).toBe(200);
  const second = await authRequest(b, "POST", "/passkey/verify-registration", {
    headers,
    body: { response: authB.register(optionsB.body), createSession: true },
  });
  expect(second.status).toBe(404);
  expect(authRepo.countUsers()).toBe(1);
});

test("an invite killed by a removal between challenge and verification makes no account", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  const headers = { "x-tally-redeem": walletInvite(ann.walletId, ann.id) };
  const jar = new CookieJar();
  const options = await authRequest(jar, "GET", "/passkey/generate-register-options", { headers, query: { context: "Bob again" } });
  await asUser(ann.cookie)(removeMember, { walletId: ann.walletId, userId: bob.id });
  const late = await authRequest(jar, "POST", "/passkey/verify-registration", {
    headers,
    body: { response: new SoftAuthenticator().register(options.body), createSession: true },
  });
  expect(late).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
  expect(authRepo.countUsers()).toBe(2);
  expect(walletRepo.listFor(ann.id)[0]?.members).toHaveLength(1);
});

test("a name is required to make an account", async () => {
  const token = tokenOf(prepareSetup(getDb(), { origin: new URL(ORIGIN) })!);
  const result = await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "   ");
  expect(result.status).toBe(400);
});

test("registration without a link token is refused, signed in or not", async () => {
  const ann = await person("Ann");
  const anonymous = await authRequest(new CookieJar(), "GET", "/passkey/generate-register-options", { query: { context: "Mallory" } });
  expect(anonymous).toMatchObject({ status: 404, body: { message: DEAD_LINK } });

  // A session is no substitute, so a stolen one can't even ask.
  const jar = new CookieJar();
  jar.take(new Response(null, { headers: { "set-cookie": ann.cookie } }));
  expect(await authRequest(jar, "GET", "/passkey/generate-register-options")).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
  expect(authRepo.passkeysOf(ann.id)).toHaveLength(0);
});

test("invite: a new person joins the wallet as a member; the link then dies", async () => {
  const ann = await person("Ann", { walletName: "Household" });
  const token = walletInvite(ann.walletId, ann.id);
  const jar = new CookieJar();
  expect((await registerThroughLink(jar, new SoftAuthenticator(), token, "Bob")).status).toBe(200);
  const bob = (await sessionUser(new Headers({ cookie: jar.header() })))!;
  expect(bob).toMatchObject({ name: "Bob", isAdmin: false });
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBe("member");
  expect(await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Carol")).toMatchObject({ status: 404 });
});

test("invite: with the reply lost, the link refuses like any dead one, and the passkey already made signs in to the one account", async () => {
  const ann = await person("Ann");
  const token = walletInvite(ann.walletId, ann.id);
  const phone = new SoftAuthenticator();
  // The reply never arrives: no cookie is kept.
  await registerThroughLink(new CookieJar(), phone, token, "Bob");
  const again = await registerThroughLink(new CookieJar(), phone, token, "Bob");
  const madeUp = await registerThroughLink(new CookieJar(), new SoftAuthenticator(), "made-up", "Mallory");
  expect(again).toEqual(madeUp);
  expect(again).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
  expect(authRepo.countUsers()).toBe(2);

  const jar = new CookieJar();
  expect((await signInWithPasskey(jar, phone)).status).toBe(200);
  const bob = (await sessionUser(new Headers({ cookie: jar.header() })))!;
  expect(bob.name).toBe("Bob");
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBe("member");
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(1);
});

test("invite: an expired link is dead", async () => {
  const ann = await person("Ann");
  const token = walletInvite(ann.walletId, ann.id, -1);
  expect(await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Bob")).toMatchObject({ status: 404, body: { message: DEAD_LINK } });
});

test("invite: a link into a deleted wallet is dead", async () => {
  const ann = await person("Ann");
  const token = walletInvite(ann.walletId, ann.id);
  walletRepo.softDelete(ann.walletId);
  expect(await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Bob")).toMatchObject({ status: 404 });
});

test("device link: a passkey for the link's owner on a new device, then sign-in with it", async () => {
  const ann = await person("Ann");
  const token = newToken();
  inviteRepo.create({ kind: "device", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 60_000), userId: ann.id, createdBy: ann.id });
  const phone = new SoftAuthenticator();
  const jar = new CookieJar();
  expect((await registerThroughLink(jar, phone, token)).status).toBe(200);
  expect((await sessionUser(new Headers({ cookie: jar.header() })))?.id).toBe(ann.id);
  expect(authRepo.countUsers()).toBe(1);
  expect(await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token)).toMatchObject({ status: 404 });

  const later = new CookieJar();
  expect((await signInWithPasskey(later, phone)).status).toBe(200);
  expect((await sessionUser(new Headers({ cookie: later.header() })))?.id).toBe(ann.id);
});

test("while the browser still holds someone's session, a link and a passkey are for whoever they belong to", async () => {
  const [ivy, jo] = [await personWithPasskey("Ivy"), await personWithPasskey("Jo")];
  const stillIvys = () => {
    const jar = new CookieJar();
    jar.take(new Response(null, { headers: { "set-cookie": ivy.cookie } }));
    return jar;
  };
  const who = async (jar: CookieJar) => (await sessionUser(new Headers({ cookie: jar.header() })))?.name;

  // The challenge is as it would be for anyone: it names none of Ivy's passkeys.
  const options = await authRequest(stillIvys(), "GET", "/passkey/generate-authenticate-options");
  expect(options.body.allowCredentials ?? []).toEqual([]);
  const signingIn = stillIvys();
  expect((await signInWithPasskey(signingIn, jo.authenticator)).status).toBe(200);
  expect(await who(signingIn)).toBe("Jo");

  const link = newToken();
  inviteRepo.create({ kind: "device", tokenHash: hashToken(link), expiresAt: new Date(Date.now() + 60_000), userId: jo.id, createdBy: jo.id });
  const addingDevice = stillIvys();
  expect((await registerThroughLink(addingDevice, new SoftAuthenticator(), link)).status).toBe(200);
  expect(await who(addingDevice)).toBe("Jo");

  const joining = stillIvys();
  expect((await registerThroughLink(joining, new SoftAuthenticator(), walletInvite(ivy.walletId, ivy.id), "Kim")).status).toBe(200);
  expect(await who(joining)).toBe("Kim");

  expect([ivy, jo].map(({ id }) => authRepo.passkeysOf(id).length)).toEqual([1, 2]);
});

test("sign out ends the session", async () => {
  const token = tokenOf(prepareSetup(getDb(), { origin: new URL(ORIGIN) })!);
  const jar = new CookieJar();
  await registerThroughLink(jar, new SoftAuthenticator(), token, "Ann");
  expect((await authRequest(jar, "POST", "/sign-out", { body: {} })).status).toBe(200);
  expect(await sessionUser(new Headers({ cookie: jar.header() }))).toBeNull();
});
