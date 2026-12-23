// A session alone can't take an account over (docs/spec.md §7.1): making a
// device link and removing a passkey each need a fresh check with one of
// your own passkeys, bound to that one action. Better Auth's own endpoints
// for these, which trusted the session, are closed. The review's repro
// (a stolen cookie mints a device link, registers the thief's passkey, then
// deletes the owner's) is the first test.
import { expect, test } from "vitest";
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import { getAuth } from "../../src/server/auth/auth";
import { sessionUser } from "../../src/server/auth/session";
import { pendingStepUps } from "../../src/server/auth/stepUp";
import { hashToken } from "../../src/server/auth/tokens";
import { getDb } from "../../src/server/core/db";
import { beginPasskeyCheck, deletePasskey, endOtherSessions, listPasskeys, ONLY_PASSKEY, renameMe, renamePasskey } from "../../src/server/fns/account";
import { createDeviceLink, createInvite } from "../../src/server/fns/invites";
import { beginReveal } from "../../src/server/fns/reveal";
import { addPasskey, person, personWithPasskey } from "../helpers/people";
import { expectSameRefusal, refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, sessionCookie, useTempDataDir } from "../helpers/server";
import { authRequest, CookieJar, registerThroughLink, SoftAuthenticator } from "../helpers/webauthn";

useTempDataDir();

const tokenIn = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").pop()!);

/** Begin a check for `action` and sign it with `authenticator`. */
async function signed(cookie: string, authenticator: SoftAuthenticator, action: Parameters<typeof beginPasskeyCheck>[0]["data"]) {
  const options = await asUser(cookie)(beginPasskeyCheck, action);
  if (options === null) throw new Error("no check was issued");
  return authenticator.assert(options) as never;
}

test("s8: a stolen session alone can't mint a device link, so it can't add the thief's passkey", async () => {
  const bob = await personWithPasskey("Bob");
  const stolen = asUser(bob.cookie);
  expect(await refusalOf(() => stolen(createDeviceLink, {}))).toMatchObject({ status: 403 });
  expect(await refusalOf(() => stolen(createDeviceLink, { userId: bob.id }))).toMatchObject({ status: 403 });
  // The thief's own authenticator can't answer a check: it holds none of Bob's passkeys.
  const options = await stolen(beginPasskeyCheck, { action: "device-link" });
  expect(() => new SoftAuthenticator().assert(options!)).toThrow();
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(1);
});

test("createDeviceLink: works after a check with your own passkey, once", async () => {
  const bob = await personWithPasskey("Bob");
  const assertion = await signed(bob.cookie, bob.authenticator, { action: "device-link" });
  const link = await asUser(bob.cookie)(createDeviceLink, { assertion });
  expect(link.url).toContain("/link/");
  // The same assertion again: its challenge is spent.
  expect((await refusalOf(() => asUser(bob.cookie)(createDeviceLink, { assertion }))).status).toBe(403);
  // And the link works: a new device registers for Bob.
  const phone = new SoftAuthenticator();
  expect((await registerThroughLink(new CookieJar(), phone, tokenIn(link.url))).status).toBe(200);
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(2);
});

test("a challenge for one purpose can't be spent on another", async () => {
  const bob = await personWithPasskey("Bob");
  await addPasskey(bob.id, bob.authenticator);
  const [, second] = authRepo.passkeysOf(bob.id);
  const as = asUser(bob.cookie);

  // A PIN-reveal challenge, answered, offered to a device link.
  const reveal = bob.authenticator.assert(await as(beginReveal, { cardId: crypto.randomUUID() })) as never;
  expect((await refusalOf(() => as(createDeviceLink, { assertion: reveal }))).status).toBe(403);

  // A device-link challenge offered to a passkey removal.
  const forLink = await signed(bob.cookie, bob.authenticator, { action: "device-link" });
  expect((await refusalOf(() => as(deletePasskey, { passkeyId: second!.id, assertion: forLink }))).status).toBe(403);

  // A removal challenge for one passkey offered for another.
  const forFirst = await signed(bob.cookie, bob.authenticator, { action: "delete-passkey", passkeyId: "some-other-id" });
  expect((await refusalOf(() => as(deletePasskey, { passkeyId: second!.id, assertion: forFirst }))).status).toBe(403);

  expect(authRepo.passkeysOf(bob.id)).toHaveLength(2);
});

test("createDeviceLink: the admin's link for someone else needs the admin's own check, for that person", async () => {
  const admin = await personWithPasskey("Ann", { isAdmin: true });
  const bob = await person("Bob");
  const as = asUser(admin.cookie);
  expect((await refusalOf(() => as(createDeviceLink, { userId: bob.id }))).status).toBe(403);
  const forSelf = await signed(admin.cookie, admin.authenticator, { action: "device-link" });
  expect((await refusalOf(() => as(createDeviceLink, { userId: bob.id, assertion: forSelf }))).status).toBe(403);
  const forBob = await signed(admin.cookie, admin.authenticator, { action: "device-link", userId: bob.id });
  expect(await as(createDeviceLink, { userId: bob.id, assertion: forBob })).toMatchObject({ url: expect.stringContaining("/link/") });
});

test("deletePasskey: needs a fresh check; never your only passkey; someone else's is refused like a random id", async () => {
  const bob = await personWithPasskey("Bob");
  const eve = await personWithPasskey("Eve");
  const as = asUser(bob.cookie);
  const [first] = authRepo.passkeysOf(bob.id);

  expect(await refusalOf(() => as(deletePasskey, { passkeyId: first!.id }))).toEqual({ status: 409, message: ONLY_PASSKEY });

  await addPasskey(bob.id, bob.authenticator);
  const [, second] = authRepo.passkeysOf(bob.id);
  expect((await refusalOf(() => as(deletePasskey, { passkeyId: second!.id }))).status).toBe(403);
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(2);

  const [evesKey] = authRepo.passkeysOf(eve.id);
  await expectSameRefusal(
    () => as(deletePasskey, { passkeyId: evesKey!.id }),
    () => as(deletePasskey, { passkeyId: "no-such-passkey" })
  );

  const assertion = await signed(bob.cookie, bob.authenticator, { action: "delete-passkey", passkeyId: second!.id });
  expect(await as(deletePasskey, { passkeyId: second!.id, assertion })).toEqual({ ok: true });
  expect(authRepo.passkeysOf(bob.id).map((p) => p.id)).toEqual([first!.id]);
});

test("Better Auth's session-only passkey and profile endpoints are closed", async () => {
  const bob = await personWithPasskey("Bob");
  const jar = new CookieJar();
  const headers = { cookie: bob.cookie };
  const [key] = authRepo.passkeysOf(bob.id);
  expect((await authRequest(jar, "POST", "/passkey/delete-passkey", { headers, body: { id: key!.id } })).status).toBe(404);
  expect((await authRequest(jar, "POST", "/passkey/update-passkey", { headers, body: { id: key!.id, name: "x" } })).status).toBe(404);
  expect((await authRequest(jar, "GET", "/passkey/list-user-passkeys", { headers })).status).toBe(404);
  // s3: /update-user took a 100,000-character name, and an `image`.
  expect((await authRequest(jar, "POST", "/update-user", { headers, body: { name: "A".repeat(100_000), image: "https://evil.example/x.png" } })).status).toBe(
    404
  );
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(1);
  expect(authRepo.getUser(bob.id)?.name).toBe("Bob");
});

test("renameMe and renamePasskey: names are validated as every name is", async () => {
  const bob = await personWithPasskey("Bob");
  const as = asUser(bob.cookie);
  await expect(as(renameMe, { name: "A".repeat(100_000) })).rejects.toThrow();
  await expect(as(renameMe, { name: "   " })).rejects.toThrow();
  expect(authRepo.getUser(bob.id)?.name).toBe("Bob");
  expect(await as(renameMe, { name: "  Robert " })).toEqual({ ok: true });
  expect(authRepo.getUser(bob.id)?.name).toBe("Robert");

  const [key] = authRepo.passkeysOf(bob.id);
  await expect(as(renamePasskey, { passkeyId: key!.id, name: "A".repeat(81) })).rejects.toThrow();
  expect(await as(renamePasskey, { passkeyId: key!.id, name: "Bob's Pixel" })).toEqual({ ok: true });
  expect((await as(listPasskeys)).map((p) => p.name)).toEqual(["Bob's Pixel"]);

  const eve = await person("Eve");
  expect((await refusalOf(() => asUser(eve.cookie)(renamePasskey, { passkeyId: key!.id, name: "mine" }))).status).toBe(404);
});

test("pending checks are capped at one per person per kind, however many card ids are asked for", async () => {
  const bob = await personWithPasskey("Bob");
  const as = asUser(bob.cookie);
  const before = pendingStepUps();
  for (let i = 0; i < 50; i++) await as(beginReveal, { cardId: crypto.randomUUID() });
  for (let i = 0; i < 5; i++) await as(beginPasskeyCheck, { action: "device-link" });
  expect(pendingStepUps() - before).toBeLessThanOrEqual(2);
});

test("someone with no passkey gets no check to answer", async () => {
  const ann = await person("Ann");
  expect(await asUser(ann.cookie)(beginPasskeyCheck, { action: "device-link" })).toBeNull();
});

test("every account function needs a session", async () => {
  for (const call of [
    () => callServerFn(listPasskeys),
    () => callServerFn(beginPasskeyCheck, { action: "device-link" }),
    () => callServerFn(renamePasskey, { passkeyId: "x", name: "y" }),
    () => callServerFn(deletePasskey, { passkeyId: "x" }),
    () => callServerFn(renameMe, { name: "y" }),
    () => callServerFn(endOtherSessions, {}),
  ]) {
    expect((await refusalOf(call)).status).toBe(401);
  }
});

/** Whether `cookie` still signs someone in. */
const signedIn = async (cookie: string) => (await sessionUser(new Headers({ cookie }))) !== null;

test("endOtherSessions: after your own check, ends your other sessions and nobody else's", async () => {
  const bob = await personWithPasskey("Bob");
  const eve = await personWithPasskey("Eve");
  const lost = await sessionCookie(bob.id);
  const as = asUser(bob.cookie);

  expect((await refusalOf(() => as(endOtherSessions, {}))).status).toBe(403);
  // A check for something else, and Eve's own check, open nothing here.
  const forLink = await signed(bob.cookie, bob.authenticator, { action: "device-link" });
  expect((await refusalOf(() => as(endOtherSessions, { assertion: forLink }))).status).toBe(403);
  const eves = await signed(eve.cookie, eve.authenticator, { action: "end-sessions" });
  expect((await refusalOf(() => as(endOtherSessions, { assertion: eves }))).status).toBe(403);
  expect(await signedIn(lost)).toBe(true);

  const assertion = await signed(bob.cookie, bob.authenticator, { action: "end-sessions" });
  expect(await as(endOtherSessions, { assertion })).toEqual({ ok: true });
  expect(await signedIn(lost)).toBe(false);
  expect(await signedIn(bob.cookie)).toBe(true);
  expect(await signedIn(eve.cookie)).toBe(true);
  // Spent: it can't be used again.
  expect((await refusalOf(() => as(endOtherSessions, { assertion }))).status).toBe(403);
});

test("deletePasskey: ends your other sessions and keeps this one; a refused removal ends none", async () => {
  const bob = await personWithPasskey("Bob");
  const eve = await personWithPasskey("Eve");
  await addPasskey(bob.id, bob.authenticator);
  const [first, second] = authRepo.passkeysOf(bob.id);
  const lost = await sessionCookie(bob.id);
  const as = asUser(bob.cookie);

  expect((await refusalOf(() => as(deletePasskey, { passkeyId: second!.id }))).status).toBe(403);
  expect(await signedIn(lost)).toBe(true);

  // Even the passkey this session signs its check with can go: the session stays.
  const assertion = await signed(bob.cookie, bob.authenticator, { action: "delete-passkey", passkeyId: first!.id });
  await as(deletePasskey, { passkeyId: first!.id, assertion });
  expect(await signedIn(lost)).toBe(false);
  expect(await signedIn(bob.cookie)).toBe(true);
  expect(await signedIn(eve.cookie)).toBe(true);
});

test.each(["endOtherSessions", "deletePasskey"] as const)("%s: device links the person made, or that let someone in as them, stop working", async (how) => {
  const admin = await personWithPasskey("Ann", { isAdmin: true });
  const bob = await person("Bob");
  const eve = await personWithPasskey("Eve");
  await addPasskey(admin.id, admin.authenticator);
  const as = asUser(admin.cookie);
  const link = async (cookie: string, authenticator: SoftAuthenticator, userId?: string) => {
    const assertion = await signed(cookie, authenticator, { action: "device-link", userId });
    return tokenIn((await asUser(cookie)(createDeviceLink, { userId, assertion })).url);
  };
  const own = await link(admin.cookie, admin.authenticator);
  const forBob = await link(admin.cookie, admin.authenticator, bob.id);
  const eves = await link(eve.cookie, eve.authenticator);
  const invite = tokenIn((await as(createInvite, { walletId: admin.walletId })).url);
  // One someone else made for this person.
  inviteRepo.create({ kind: "device", tokenHash: hashToken("made-by-eve"), expiresAt: new Date(Date.now() + 60_000), userId: admin.id, createdBy: eve.id });

  const [first] = authRepo.passkeysOf(admin.id);
  if (how === "endOtherSessions") {
    await as(endOtherSessions, { assertion: await signed(admin.cookie, admin.authenticator, { action: "end-sessions" }) });
  } else {
    const assertion = await signed(admin.cookie, admin.authenticator, { action: "delete-passkey", passkeyId: first!.id });
    await as(deletePasskey, { passkeyId: first!.id, assertion });
  }

  for (const token of [own, forBob, "made-by-eve"]) {
    expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token)).status).toBe(404);
  }
  expect(authRepo.passkeysOf(bob.id)).toEqual([]);
  // Eve's own link, and the wallet invite, are nobody's business here.
  expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), eves)).status).toBe(200);
  expect(inviteRepo.redeemable(hashToken(invite))).not.toBeNull();
});

test("if the sessions can't be ended, the device links and the passkey stay too", async () => {
  const bob = await personWithPasskey("Bob");
  await addPasskey(bob.id, bob.authenticator);
  await sessionCookie(bob.id);
  const [first] = authRepo.passkeysOf(bob.id);
  inviteRepo.create({ kind: "device", tokenHash: hashToken("t"), expiresAt: new Date(Date.now() + 60_000), userId: bob.id, createdBy: bob.id });
  const forSessions = await signed(bob.cookie, bob.authenticator, { action: "end-sessions" });
  const forPasskey = await signed(bob.cookie, bob.authenticator, { action: "delete-passkey", passkeyId: first!.id });
  getDb().run("CREATE TRIGGER stuck BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'stuck'); END");
  await expect(asUser(bob.cookie)(endOtherSessions, { assertion: forSessions })).rejects.toThrow();
  await expect(asUser(bob.cookie)(deletePasskey, { passkeyId: first!.id, assertion: forPasskey })).rejects.toThrow();
  expect(inviteRepo.redeemable(hashToken("t"))).not.toBeNull();
  expect(authRepo.passkeysOf(bob.id)).toHaveLength(2);
});

test("/end-session ends the session it names, not the one the cookie holds, and says so if it can't", async () => {
  const bob = await person("Bob");
  const old = (await getAuth().api.getSession({ headers: new Headers({ cookie: bob.cookie }) }))!.session.id;
  const newer = await sessionCookie(bob.id);
  const end = (sessionId: unknown) => authRequest(new CookieJar(), "POST", "/end-session", { headers: { cookie: newer }, body: { sessionId } });

  getDb().run("CREATE TRIGGER stuck BEFORE DELETE ON session BEGIN SELECT RAISE(ABORT, 'stuck'); END");
  expect((await end(old)).status).toBe(500);
  expect(await signedIn(bob.cookie)).toBe(true);
  getDb().run("DROP TRIGGER stuck");

  const ended = await end(old);
  expect(ended.status).toBe(200);
  expect(ended.response.headers.getSetCookie()).toEqual([]);
  expect(await signedIn(bob.cookie)).toBe(false);
  expect(await signedIn(newer)).toBe(true);
  // Already gone, or never there: done too, and the answer is the same.
  for (const id of [old, crypto.randomUUID()]) expect((await end(id)).status).toBe(200);
  expect((await end("")).status).toBe(400);
  // The secret half of a session names nothing here.
  const token = newer.split("=")[1]!.split(".")[0]!;
  expect((await end(token)).status).toBe(200);
  expect(await signedIn(newer)).toBe(true);
});
