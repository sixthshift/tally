// Deleted wallets (docs/spec.md §3.8, §7.2): who can bring one back, what comes
// back with it, and what still reaches it meanwhile.
import { expect, test } from "vitest";
import inviteRepo from "../../src/db/models/invite/repo";
import walletRepo from "../../src/db/models/wallet/repo";
import { balanceOf } from "../../src/domain/ledger";
import { handlePhotoGet, handlePhotoUpload } from "../../src/server/cards/photos";
import { getDb } from "../../src/server/core/db";
import { deleteCard, listDeletedCards, moveCard, restoreCard, setArchived } from "../../src/server/fns/cards";
import { acceptInvite, createInvite, listInvites } from "../../src/server/fns/invites";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { deleteWallet, leaveWallet, listDeletedWallets, removeMember, renameWallet, restoreWallet, setRole } from "../../src/server/fns/wallets";
import { revealPorts } from "../../src/server/reveal/ports";
import { type Person, person } from "../helpers/people";
import { expectSameRefusal, refusalOf } from "../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../helpers/server";
import { addCard, household as cardHousehold, jpeg, newEntry, PIN, photoRequest, post, uploadRequest } from "./cards/fixtures";

useTempDataDir();

const random = () => crypto.randomUUID();
const later = () => new Promise((resolve) => setTimeout(resolve, 5));
const snapshotOf = (who: Person) => asUser(who.cookie)(getSnapshot);
const listOf = async (who: Person) => (await asUser(who.cookie)(listDeletedWallets)).map((w) => w.id);
const remove = (who: Person, walletId: string) => asUser(who.cookie)(deleteWallet, { walletId });
const restore = (who: Person, walletId: string) => asUser(who.cookie)(restoreWallet, { walletId });
const entryCount = () => (getDb().query("SELECT count(*) AS n FROM entry").get() as { n: number }).n;

/** Ann and Cat own the wallet, Bob is a plain member, Dan was removed from it, Eve never was in it. */
async function household() {
  const { ann, bob, eve } = await cardHousehold();
  const [cat, dan] = [await person("Cat"), await person("Dan")];
  walletRepo.addMember(ann.walletId, cat.id, "owner");
  walletRepo.addMember(ann.walletId, dan.id, "owner");
  await asUser(ann.cookie)(removeMember, { walletId: ann.walletId, userId: dan.id });
  return { ann, bob, cat, dan, eve, walletId: ann.walletId };
}

async function inviteTo(who: Person, walletId: string): Promise<string> {
  const { url } = await asUser(who.cookie)(createInvite, { walletId });
  return decodeURIComponent(new URL(url).pathname.split("/").pop()!);
}

/** `who` has no list, and trying says exactly what a made-up id says. */
async function cantRestore(who: Person, walletId: string) {
  expect(await asUser(who.cookie)(listDeletedWallets)).toEqual([]);
  await expectSameRefusal(
    () => restore(who, walletId),
    () => restore(who, random())
  );
}

test("both calls need a session", async () => {
  expect(await refusalOf(() => callServerFn(listDeletedWallets))).toEqual({ status: 401, message: "Sign in to continue" });
  expect(await refusalOf(() => callServerFn(restoreWallet, { walletId: random() }))).toEqual({ status: 401, message: "Sign in to continue" });
});

test("a co-owner restores what another owner deleted: the same members, roles and cards, with their numbers, PINs, photos and history", async () => {
  const { ann, bob, cat, dan, walletId } = await household();
  const card = await addCard(ann, { label: "Birthday" });
  const archived = await addCard(ann, { merchant: "Kmart" });
  await asUser(ann.cookie)(setArchived, { id: archived.id, archived: true });
  await post(bob.cookie, [newEntry(card.id)]);
  const uploaded = await handlePhotoUpload(uploadRequest(ann.cookie, card.id, "front", jpeg()), card.id);
  const photoId = ((await uploaded.json()) as { photos: { id: string }[] }).photos[0]!.id;
  const before = await Promise.all([ann, bob, cat].map(snapshotOf));

  await remove(ann, walletId);
  for (const who of [ann, bob, cat]) {
    expect(await snapshotOf(who)).toMatchObject({ cards: [], entries: [] });
    expect(await revealPorts().pinOf(who.id, card.id)).toBeNull();
    expect((await handlePhotoGet(photoRequest(who.cookie, photoId), photoId)).status).toBe(404);
  }
  expect(await restore(cat, walletId)).toEqual({ ok: true });

  const after = await Promise.all([ann, bob, cat].map(snapshotOf));
  expect(after).toEqual(before.map((snapshot) => ({ ...snapshot, serverTime: expect.any(String) })));
  expect((await snapshotOf(dan)).wallets.map((w) => w.id)).toEqual([dan.walletId]);
  expect(await revealPorts().pinOf(bob.id, card.id)).toBe(PIN);
  const photo = await handlePhotoGet(photoRequest(bob.cookie, photoId), photoId);
  expect(new Uint8Array(await photo.arrayBuffer())).toEqual(jpeg());
});

test("only its owners at the delete see it listed or restore it; a member, someone removed, someone who left, a stranger and a made-up id are refused alike", async () => {
  const { ann, bob, cat, dan, eve, walletId } = await household();
  const fay = await person("Fay");
  walletRepo.addMember(walletId, fay.id, "owner");
  await asUser(fay.cookie)(leaveWallet, { walletId });
  const token = await inviteTo(ann, walletId);
  await remove(ann, walletId);

  // Nobody gets in, or up, while it is deleted.
  expect((await refusalOf(() => asUser(eve.cookie)(acceptInvite, { token }))).status).toBe(404);
  for (const call of [
    () => asUser(ann.cookie)(setRole, { walletId, userId: bob.id, role: "owner" }),
    () => asUser(ann.cookie)(renameWallet, { walletId, name: "X" }),
    () => asUser(ann.cookie)(createInvite, { walletId }),
    () => asUser(ann.cookie)(listInvites, { walletId }),
    () => asUser(bob.cookie)(leaveWallet, { walletId }),
    () => remove(cat, walletId),
  ])
    expect(await refusalOf(call)).toEqual({ status: 404, message: "Not found" });

  for (const who of [bob, dan, eve, fay]) await cantRestore(who, walletId);
  expect(walletRepo.get(walletId)).toBeNull();
  expect(await listOf(ann)).toEqual([walletId]);
  expect(await listOf(cat)).toEqual([walletId]);
  await restore(ann, walletId);
  // Back, it is no more theirs to ask about than before, a plain member's included.
  for (const who of [bob, dan, eve, fay]) await cantRestore(who, walletId);
});

test("the owners who count are those at the latest delete: promoted or invited since the first can, demoted since can't", async () => {
  const { ann, bob, cat, eve, walletId } = await household();
  await remove(ann, walletId);
  await restore(cat, walletId);
  await asUser(ann.cookie)(setRole, { walletId, userId: bob.id, role: "owner" });
  await asUser(ann.cookie)(setRole, { walletId, userId: cat.id, role: "member" });
  await asUser(eve.cookie)(acceptInvite, { token: await inviteTo(ann, walletId) });
  await remove(bob, walletId);
  await cantRestore(cat, walletId);
  await cantRestore(eve, walletId);
  expect(await listOf(ann)).toEqual([walletId]);
  await restore(bob, walletId);
  expect((await snapshotOf(eve)).wallets.map((w) => w.id)).toContain(walletId);
});

test("the list: the wallets you can restore, latest first, counting only the cards that would come back, and nothing else", async () => {
  const { ann, walletId } = await household();
  await addCard(ann);
  const gone = await addCard(ann);
  await asUser(ann.cookie)(deleteCard, { id: gone.id });
  const work = walletRepo.create("Work", ann.id);
  await remove(ann, walletId);
  await later();
  await remove(ann, work.id);
  // Every field, so one added later has to be looked at here.
  expect(await asUser(ann.cookie)(listDeletedWallets)).toEqual([
    { id: work.id, name: "Work", deletedAt: expect.any(String), cardCount: 0 },
    { id: walletId, name: "Ann's wallet", deletedAt: expect.any(String), cardCount: 1 },
  ]);
  await restore(ann, work.id);
  expect(await listOf(ann)).toEqual([walletId]);
});

test("a card deleted before its wallet can't be restored while the wallet is gone, and stays deleted after, under its own rule", async () => {
  const { ann, bob, eve, walletId } = await household();
  const card = await addCard(ann);
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  await later();
  await asUser(eve.cookie)(acceptInvite, { token: await inviteTo(ann, walletId) });
  await remove(ann, walletId);
  expect(await asUser(ann.cookie)(listDeletedCards)).toEqual([]);
  await expectSameRefusal(
    () => asUser(ann.cookie)(restoreCard, { id: card.id }),
    () => asUser(ann.cookie)(restoreCard, { id: random() })
  );
  await restore(ann, walletId);
  expect((await snapshotOf(ann)).cards).toEqual([]);
  expect(await asUser(eve.cookie)(listDeletedCards)).toEqual([]);
  expect((await asUser(bob.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([card.id]);
  await asUser(bob.cookie)(restoreCard, { id: card.id });
  expect((await snapshotOf(ann)).cards).toHaveLength(1);
});

test("an unused invite stays dead after a restore; one made since still works when a second owner restores it again", async () => {
  const { ann, cat, eve, walletId } = await household();
  const old = await inviteTo(ann, walletId);
  const elsewhere = await inviteTo(eve, eve.walletId);
  await remove(ann, walletId);
  await restore(ann, walletId);
  expect((await refusalOf(() => asUser(eve.cookie)(acceptInvite, { token: old }))).status).toBe(404);
  expect(await asUser(ann.cookie)(listInvites, { walletId })).toEqual([]);

  const fresh = await inviteTo(ann, walletId);
  expect(await restore(cat, walletId)).toEqual({ ok: true });
  expect(await asUser(eve.cookie)(acceptInvite, { token: fresh })).toEqual({ walletId });
  expect(await asUser(ann.cookie)(acceptInvite, { token: elsewhere })).toEqual({ walletId: eve.walletId });
});

test("two owners at once: one delete wins and keeps its time, both restores succeed, and it can all happen again", async () => {
  const { ann, bob, cat, walletId } = await household();
  await addCard(ann);
  for (let round = 0; round < 2; round++) {
    const deletes = await Promise.allSettled([remove(ann, walletId), remove(cat, walletId)]);
    expect(deletes.map((d) => d.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await Promise.all([restore(ann, walletId), restore(cat, walletId)])).toEqual([{ ok: true }, { ok: true }]);
    expect((await snapshotOf(bob)).cards).toHaveLength(1);
    expect(await listOf(ann)).toEqual([]);
  }
});

test("restoring and killing its invites are one transaction", async () => {
  const { ann, walletId } = await household();
  await inviteTo(ann, walletId);
  await remove(ann, walletId);
  getDb().exec("CREATE TRIGGER no_expire BEFORE UPDATE ON invite BEGIN SELECT RAISE(ABORT, 'forced'); END");
  await expect(restore(ann, walletId)).rejects.toThrow();
  expect(walletRepo.get(walletId)).toBeNull();
  expect(inviteRepo.outstandingFor(walletId)).toHaveLength(1);
});

test("a late spend on a deleted wallet's card is kept from anyone who was a member, and counts once when it's back", async () => {
  const { ann, bob, dan, eve, walletId } = await household();
  const card = await addCard(ann);
  const gone = await addCard(ann);
  await asUser(ann.cookie)(deleteCard, { id: gone.id });
  await remove(ann, walletId);
  const before = entryCount();

  const spend = newEntry(card.id);
  const onGone = newEntry(gone.id);
  const bad = newEntry(card.id, { amountCents: 0 });
  const answer = { accepted: [spend.id, onGone.id], rejected: [{ id: bad.id, reason: "amount_not_positive" }], onDeleted: [spend.id, onGone.id] };
  expect(await post(bob.cookie, [spend, onGone, bad])).toEqual(answer);
  // The reply was lost: the same answer, and nothing stored twice.
  expect(await post(bob.cookie, [spend, onGone, bad])).toEqual(answer);
  expect(entryCount()).toBe(before + 2);
  expect(await snapshotOf(bob)).toMatchObject({ cards: [], entries: [], departures: [] });

  // Everyone else gets what a made-up card gets, even for an entry already there.
  for (const who of [dan, eve]) {
    const tries = [newEntry(card.id), spend, newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id }), newEntry(random())];
    const refused = await post(who.cookie, tries);
    expect(refused).toEqual({ accepted: [], rejected: expect.any(Array) });
    expect(refused.rejected.map((r) => r.reason)).toEqual(Array(4).fill("not_found"));
  }
  expect(entryCount()).toBe(before + 2);

  await restore(ann, walletId);
  const { entries } = await snapshotOf(ann);
  expect(balanceOf(entries.filter((e) => e.cardId === card.id))).toBe(5000 - 1240);
  expect(await post(bob.cookie, [spend])).toEqual({ accepted: [spend.id], rejected: [] });
  expect(entryCount()).toBe(before + 2);
});

test("a card moved to a wallet you aren't in stays not found when that wallet is deleted", async () => {
  const { ann, bob } = await household();
  const hidden = walletRepo.create("Hidden", ann.id);
  const card = await addCard(ann);
  await asUser(ann.cookie)(moveCard, { id: card.id, walletId: hidden.id });
  await remove(ann, hidden.id);
  expect((await post(bob.cookie, [newEntry(card.id)])).rejected).toMatchObject([{ reason: "not_found" }]);
  await cantRestore(bob, hidden.id);
});
