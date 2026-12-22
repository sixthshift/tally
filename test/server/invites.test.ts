import { afterEach, expect, test, vi } from "vitest";
import inviteRepo from "../../src/db/models/invite/repo";
import walletRepo from "../../src/db/models/wallet/repo";
import { hashToken } from "../../src/server/auth/tokens";
import { acceptInvite, createDeviceLink, createInvite, JOIN_LIMIT, listInvites, listPeople, revokeInvite } from "../../src/server/fns/invites";
import { leaveWallet, removeMember } from "../../src/server/fns/wallets";
import { person } from "../helpers/people";
import { expectSameRefusal, refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";

useTempDataDir();

afterEach(() => {
  vi.useRealTimers();
});

const random = () => crypto.randomUUID();
const tokenIn = (url: string) => decodeURIComponent(new URL(url).pathname.split("/").pop()!);

test("createInvite: a 48-hour link at the public origin, storing only the token's hash", async () => {
  const ann = await person("Ann");
  const before = Date.now();
  const { url, expiresAt } = await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
  expect(url).toMatch(/^http:\/\/localhost:9977\/invite\/[A-Za-z0-9_-]{43}$/);
  const hours = (Date.parse(expiresAt) - before) / 3_600_000;
  expect(hours).toBeGreaterThan(47.9);
  expect(hours).toBeLessThan(48.1);
  const token = tokenIn(url);
  const [row] = inviteRepo.outstandingFor(ann.walletId);
  expect(row).toMatchObject({ kind: "wallet", walletId: ann.walletId, createdBy: ann.id });
  expect(inviteRepo.redeemable(hashToken(token))?.id).toBe(row!.id);
  // The token itself appears nowhere in the database.
  const { getDb } = await import("../../src/server/core/db");
  const dump = JSON.stringify(getDb().query("SELECT * FROM invite").all());
  expect(dump).not.toContain(token);
});

test("acceptInvite: a signed-in person joins; the link is single use", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const carol = await person("Carol");
  const token = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  expect(await asUser(bob.cookie)(acceptInvite, { token })).toEqual({ walletId: ann.walletId });
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBe("member");
  expect(await refusalOf(() => asUser(carol.cookie)(acceptInvite, { token }))).toEqual({ status: 404, message: "Not found" });
});

test("acceptInvite: someone already in the wallet leaves the link unused", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const token = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  expect(await asUser(ann.cookie)(acceptInvite, { token })).toEqual({ walletId: ann.walletId });
  expect(await asUser(bob.cookie)(acceptInvite, { token })).toEqual({ walletId: ann.walletId });
});

test("acceptInvite: whoever used the link can ask again, as after a lost reply, and nothing changes", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const carol = await person("Carol");
  const token = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  const join = (who: { cookie: string }) => asUser(who.cookie)(acceptInvite, { token });
  const refused = { status: 404, message: "Not found" };
  await join(bob);
  const { getDb } = await import("../../src/server/core/db");
  const state = () => ["wallet_member", "invite"].map((table) => getDb().query(`SELECT * FROM ${table}`).all());
  const before = state();
  expect(await join(bob)).toEqual({ walletId: ann.walletId });
  expect(state()).toEqual(before);
  // Nobody else, though the answer is the one for a made-up link.
  expect(await refusalOf(() => join(carol))).toEqual(refused);
  expect(await refusalOf(() => asUser(carol.cookie)(acceptInvite, { token: "made-up" }))).toEqual(refused);
  // Nor someone already in the wallet, who didn't use it.
  expect(await refusalOf(() => join(ann))).toEqual(refused);

  walletRepo.softDelete(ann.walletId);
  expect(await refusalOf(() => join(bob))).toEqual(refused);
  walletRepo.restore(ann.walletId);
  // Removed, they can't let themselves back in.
  walletRepo.removeMember(ann.walletId, bob.id);
  expect(await refusalOf(() => join(bob))).toEqual(refused);
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBeNull();
});

test("acceptInvite: a link expires after 48 hours", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const token = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.now() + 48 * 3_600_000 + 1000);
  expect((await refusalOf(() => asUser(bob.cookie)(acceptInvite, { token }))).status).toBe(404);
});

test("acceptInvite: a device link or a made-up token is not an invite", async () => {
  const ann = await person("Ann");
  const token = tokenIn((await asUser(ann.cookie)(createDeviceLink, {})).url);
  expect((await refusalOf(() => asUser(ann.cookie)(acceptInvite, { token }))).status).toBe(404);
  expect((await refusalOf(() => asUser(ann.cookie)(acceptInvite, { token: "made-up" }))).status).toBe(404);
});

test("acceptInvite: is rate limited per person", async () => {
  const bob = await person("Bob");
  for (let i = 0; i < JOIN_LIMIT.max; i++) expect((await refusalOf(() => asUser(bob.cookie)(acceptInvite, { token: `guess-${i}` }))).status).toBe(404);
  expect((await refusalOf(() => asUser(bob.cookie)(acceptInvite, { token: "one-more" }))).status).toBe(429);
});

test("createInvite: owners only; someone else's wallet is refused like a random id", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const eve = await person("Eve");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  expect((await refusalOf(() => asUser(bob.cookie)(createInvite, { walletId: ann.walletId }))).status).toBe(403);
  await expectSameRefusal(
    () => asUser(eve.cookie)(createInvite, { walletId: ann.walletId }),
    () => asUser(eve.cookie)(createInvite, { walletId: random() })
  );
});

test("revokeInvite: an owner revokes; the link is then dead", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const token = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  const [row] = inviteRepo.outstandingFor(ann.walletId);
  expect(await asUser(ann.cookie)(revokeInvite, { inviteId: row!.id })).toEqual({ ok: true });
  expect(inviteRepo.outstandingFor(ann.walletId)).toEqual([]);
  expect((await refusalOf(() => asUser(bob.cookie)(acceptInvite, { token }))).status).toBe(404);
});

test("revokeInvite: someone else's invite or device link is refused like a random id", async () => {
  const ann = await person("Ann");
  const eve = await person("Eve");
  await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
  const [walletInvite] = inviteRepo.outstandingFor(ann.walletId);
  await asUser(ann.cookie)(createDeviceLink, {});
  const { getDb } = await import("../../src/server/core/db");
  const device = getDb().query<{ id: string }, []>("SELECT id FROM invite WHERE kind = 'device'").get()!;
  const as = asUser(eve.cookie);
  await expectSameRefusal(
    () => as(revokeInvite, { inviteId: walletInvite!.id }),
    () => as(revokeInvite, { inviteId: random() })
  );
  await expectSameRefusal(
    () => as(revokeInvite, { inviteId: device.id }),
    () => as(revokeInvite, { inviteId: random() })
  );
});

test("createDeviceLink: your own, valid 15 minutes", async () => {
  const ann = await person("Ann");
  const before = Date.now();
  const { url, expiresAt } = await asUser(ann.cookie)(createDeviceLink, {});
  expect(url).toMatch(/^http:\/\/localhost:9977\/link\/[A-Za-z0-9_-]{43}$/);
  const minutes = (Date.parse(expiresAt) - before) / 60_000;
  expect(minutes).toBeGreaterThan(14.9);
  expect(minutes).toBeLessThan(15.1);
  expect(await asUser(ann.cookie)(createDeviceLink, { userId: ann.id })).toMatchObject({ url: expect.any(String) });
});

test("createDeviceLink: for someone else only by the admin; a non-admin is refused like a random id", async () => {
  const admin = await person("Ann", { isAdmin: true });
  const bob = await person("Bob");
  const eve = await person("Eve");
  expect(await asUser(admin.cookie)(createDeviceLink, { userId: bob.id })).toMatchObject({ url: expect.stringContaining("/link/") });
  await expectSameRefusal(
    () => asUser(eve.cookie)(createDeviceLink, { userId: bob.id }),
    () => asUser(eve.cookie)(createDeviceLink, { userId: random() })
  );
  expect((await refusalOf(() => asUser(admin.cookie)(createDeviceLink, { userId: random() }))).status).toBe(404);
});

test("listInvites: an owner sees the wallet's unused invites, never their tokens", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const { url } = await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
  await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
  const listed = await asUser(ann.cookie)(listInvites, { walletId: ann.walletId });
  expect(listed).toHaveLength(2);
  expect(listed[0]).toMatchObject({ id: expect.any(String), expiresAt: expect.any(String), createdByName: "Ann" });
  expect(JSON.stringify(listed)).not.toContain(tokenIn(url));
  // A used one drops off.
  await asUser(bob.cookie)(acceptInvite, { token: tokenIn(url) });
  expect(await asUser(ann.cookie)(listInvites, { walletId: ann.walletId })).toHaveLength(1);
});

test("listInvites: owners only; someone else's wallet is refused like a random id", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const eve = await person("Eve");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  expect((await refusalOf(() => asUser(bob.cookie)(listInvites, { walletId: ann.walletId }))).status).toBe(403);
  await expectSameRefusal(
    () => asUser(eve.cookie)(listInvites, { walletId: ann.walletId }),
    () => asUser(eve.cookie)(listInvites, { walletId: random() })
  );
});

test("listPeople: the admin sees everyone; anyone else gets a 404", async () => {
  const admin = await person("Ann", { isAdmin: true });
  const bob = await person("Bob");
  expect((await asUser(admin.cookie)(listPeople)).map((p) => [p.name, p.isAdmin])).toEqual([
    ["Ann", true],
    ["Bob", false],
  ]);
  expect(await refusalOf(() => asUser(bob.cookie)(listPeople))).toEqual({ status: 404, message: "Not found" });
});

test("every invite function needs a session", async () => {
  const ann = await person("Ann");
  for (const call of [
    () => callServerFn(createInvite, { walletId: ann.walletId }),
    () => callServerFn(revokeInvite, { inviteId: random() }),
    () => callServerFn(createDeviceLink, {}),
    () => callServerFn(acceptInvite, { token: "x" }),
    () => callServerFn(listInvites, { walletId: ann.walletId }),
    () => callServerFn(listPeople),
  ]) {
    expect((await refusalOf(call)).status).toBe(401);
  }
});

test("a wallet invite dies when its maker is removed, leaves, or is made a member", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const carol = await person("Carol");
  walletRepo.addMember(ann.walletId, bob.id, "owner");
  const byBob = () => asUser(bob.cookie)(createInvite, { walletId: ann.walletId }).then((link) => tokenIn(link.url));

  const demoted = await byBob();
  walletRepo.setRole(ann.walletId, bob.id, "member");
  expect((await refusalOf(() => asUser(carol.cookie)(acceptInvite, { token: demoted }))).status).toBe(404);
  expect(await asUser(ann.cookie)(listInvites, { walletId: ann.walletId })).toEqual([]);

  walletRepo.setRole(ann.walletId, bob.id, "owner");
  const removed = await byBob();
  walletRepo.removeMember(ann.walletId, bob.id);
  expect((await refusalOf(() => asUser(carol.cookie)(acceptInvite, { token: removed }))).status).toBe(404);
  expect(walletRepo.roleOf(ann.walletId, carol.id)).toBeNull();

  // Ann's own invite still works.
  const byAnn = tokenIn((await asUser(ann.cookie)(createInvite, { walletId: ann.walletId })).url);
  expect(await asUser(carol.cookie)(acceptInvite, { token: byAnn })).toEqual({ walletId: ann.walletId });
});

test("removing someone kills every unused invite to that wallet, whoever made it, and no other wallet's", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const cat = await person("Cat");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  walletRepo.addMember(ann.walletId, cat.id, "owner");
  const invite = async (owner: { cookie: string }, walletId: string) => tokenIn((await asUser(owner.cookie)(createInvite, { walletId })).url);
  const join = (who: { cookie: string }, token: string) => asUser(who.cookie)(acceptInvite, { token });
  const held = [await invite(ann, ann.walletId), await invite(cat, ann.walletId)];
  const elsewhere = await invite(cat, cat.walletId);
  // Still in the wallet, Bob can open one without using it up.
  await join(bob, held[0]!);

  await asUser(ann.cookie)(removeMember, { walletId: ann.walletId, userId: bob.id });
  for (const token of held) expect(await refusalOf(() => join(bob, token))).toEqual({ status: 404, message: "Not found" });
  expect(walletRepo.roleOf(ann.walletId, bob.id)).toBeNull();
  expect(await asUser(ann.cookie)(listInvites, { walletId: ann.walletId })).toEqual([]);

  expect(await join(bob, elsewhere)).toEqual({ walletId: cat.walletId });
  expect(await join(bob, await invite(ann, ann.walletId))).toEqual({ walletId: ann.walletId });
});

test("a removal that's refused, and someone leaving, leave the wallet's invites alone", async () => {
  const ann = await person("Ann");
  const bob = await person("Bob");
  const cat = await person("Cat");
  walletRepo.addMember(ann.walletId, bob.id, "member");
  await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
  const waiting = async () => (await asUser(ann.cookie)(listInvites, { walletId: ann.walletId })).length;
  // Bob is no owner, Ann is the only one, and Cat isn't in it.
  for (const [who, userId] of [
    [bob, ann.id],
    [ann, ann.id],
    [ann, cat.id],
  ] as const) {
    await refusalOf(() => asUser(who.cookie)(removeMember, { walletId: ann.walletId, userId }));
  }
  expect(await waiting()).toBe(1);
  await asUser(bob.cookie)(leaveWallet, { walletId: ann.walletId });
  expect(await waiting()).toBe(1);
  // An owner removing themselves is leaving too.
  walletRepo.addMember(ann.walletId, cat.id, "owner");
  await asUser(cat.cookie)(removeMember, { walletId: ann.walletId, userId: cat.id });
  expect(await waiting()).toBe(1);
});
