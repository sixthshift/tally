// Deleted and moved cards (docs/spec.md §3.4, §3.6, §7.2): who can bring one
// back, what still reaches it meanwhile, and who is told where it went.
import { afterEach, describe, expect, test, vi } from "vitest";
import walletRepo from "../../../src/db/models/wallet/repo";
import { balanceOf } from "../../../src/domain/ledger";
import { handlePhotoDelete, handlePhotoGet, handlePhotoUpload } from "../../../src/server/cards/photos";
import { getDb } from "../../../src/server/core/db";
import { deleteCard, listDeletedCards, moveCard, restoreCard, setArchived, updateCard } from "../../../src/server/fns/cards";
import { acceptInvite, createInvite } from "../../../src/server/fns/invites";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { revealPorts } from "../../../src/server/reveal/ports";
import { person } from "../../helpers/people";
import { expectSameRefusal, refusalOf } from "../../helpers/refusal";
import { asUser, callServerFn, useTempDataDir } from "../../helpers/server";
import { addCard, household, jpeg, NUMBER, newEntry, PIN, photoRequest, post, routeCall, uploadRequest } from "./fixtures";

useTempDataDir();
afterEach(() => vi.useRealTimers());

const random = () => crypto.randomUUID();
const count = (sql: string) => (getDb().query(sql).get() as { n: number }).n;
const snapshotOf = (who: { cookie: string }) => asUser(who.cookie)(getSnapshot);
/** As JSON without its UUIDs, whose random digits can match a short number or PIN. */
const textOf = (value: unknown) => JSON.stringify(value).replaceAll(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "");
const departuresOf = async (who: { cookie: string }) => (await snapshotOf(who)).departures;

async function upload(cookie: string, cardId: string): Promise<string> {
  const response = await handlePhotoUpload(uploadRequest(cookie, cardId, "front", jpeg()), cardId);
  return ((await response.json()) as { photos: { id: string }[] }).photos[0]!.id;
}

test("both calls need a session", async () => {
  expect(await refusalOf(() => callServerFn(listDeletedCards))).toEqual({ status: 401, message: "Sign in to continue" });
  expect(await refusalOf(() => callServerFn(restoreCard, { id: random() }))).toEqual({ status: 401, message: "Sign in to continue" });
});

test("delete then restore gives back the same number, PIN, photo, history, balance and wallet, still archived", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann, { label: "Birthday", notes: "from Mum" });
  const photoId = await upload(ann.cookie, card.id);
  await post(bob.cookie, [newEntry(card.id)]);
  await asUser(ann.cookie)(setArchived, { id: card.id, archived: true });
  const before = await snapshotOf(bob);

  await asUser(ann.cookie)(deleteCard, { id: card.id });
  expect(await asUser(bob.cookie)(restoreCard, { id: card.id })).toEqual({ ok: true });

  const after = await snapshotOf(bob);
  expect(after.cards).toEqual([{ ...before.cards[0], updatedAt: expect.any(String) }]);
  expect(after.cards[0]).toMatchObject({ number: NUMBER, walletId: ann.walletId, archivedAt: expect.any(String) });
  expect(after.entries).toEqual(before.entries);
  expect(after.audits.map((a) => [a.action, a.userName])).toEqual([
    ["delete_card", "Ann"],
    ["restore_card", "Bob"],
  ]);
  expect(await revealPorts().pinOf(bob.id, card.id)).toBe(PIN);
  const photo = await handlePhotoGet(photoRequest(bob.cookie, photoId), photoId);
  expect(new Uint8Array(await photo.arrayBuffer())).toEqual(jpeg());
});

test("restoring a card that is already back succeeds and records nothing more; it can be deleted and restored again", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  await Promise.all([asUser(ann.cookie)(restoreCard, { id: card.id }), asUser(bob.cookie)(restoreCard, { id: card.id })]);
  await asUser(bob.cookie)(restoreCard, { id: card.id });
  expect(count("SELECT count(*) AS n FROM audit WHERE action = 'restore_card'")).toBe(1);
  await asUser(bob.cookie)(deleteCard, { id: card.id });
  expect(await asUser(ann.cookie)(listDeletedCards)).toEqual([expect.objectContaining({ id: card.id, deletedByName: "Bob" })]);
  expect(await departuresOf(ann)).toEqual([expect.objectContaining({ userName: "Bob" })]);
  await asUser(ann.cookie)(restoreCard, { id: card.id });
  expect((await snapshotOf(bob)).cards).toHaveLength(1);
  expect((await snapshotOf(bob)).audits.map((a) => a.action)).toEqual(["delete_card", "restore_card", "delete_card", "restore_card"]);
});

test("restoring and recording it are one transaction", async () => {
  const { ann } = await household();
  const card = await addCard(ann);
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  getDb().exec("CREATE TRIGGER no_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'forced'); END");
  await expect(asUser(ann.cookie)(restoreCard, { id: card.id })).rejects.toThrow();
  expect((await snapshotOf(ann)).cards).toEqual([]);
});

test("the list has your wallets' deleted cards, latest first, with a balance and nothing secret", async () => {
  const { ann, bob, eve } = await household();
  const first = await addCard(ann, { merchant: "Myer", label: "Birthday", notes: "SECRET-NOTE" });
  await upload(ann.cookie, first.id);
  await post(bob.cookie, [newEntry(first.id, { note: "SECRET-SPEND-NOTE" })]);
  const second = await addCard(bob, { merchant: "Coles" });
  await addCard(ann, { merchant: "Kept" });
  await asUser(ann.cookie)(deleteCard, { id: first.id });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await asUser(bob.cookie)(deleteCard, { id: second.id });

  const list = await asUser(bob.cookie)(listDeletedCards);
  const common = { currency: "AUD", deletedAt: expect.any(String) };
  // Every field, so one added later has to be looked at here.
  expect(list).toEqual([
    { ...common, id: second.id, walletId: bob.walletId, merchant: "Coles", label: null, balanceCents: 5000, deletedById: bob.id, deletedByName: "Bob" },
    { ...common, id: first.id, walletId: ann.walletId, merchant: "Myer", label: "Birthday", balanceCents: 3760, deletedById: ann.id, deletedByName: "Ann" },
  ]);
  expect(textOf(list)).not.toMatch(/SECRET|7890|8642|v1:/);
  expect((await asUser(ann.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([first.id]);
  expect(await asUser(eve.cookie)(listDeletedCards)).toEqual([]);
});

test("someone in another wallet, and someone removed: no list, no restore, no entry, and nothing to tell them apart from a random id", async () => {
  const { ann, bob, eve } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  await post(ann.cookie, [spend]);
  await asUser(ann.cookie)(deleteCard, { id: card.id });

  const learnsNothing = async (who: { cookie: string }) => {
    expect(await asUser(who.cookie)(listDeletedCards)).toEqual([]);
    expect(await departuresOf(who)).toEqual([]);
    await expectSameRefusal(
      () => asUser(who.cookie)(restoreCard, { id: card.id }),
      () => asUser(who.cookie)(restoreCard, { id: random() })
    );
    const entries = [newEntry(card.id), newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id }), spend, newEntry(random())];
    const answer = await post(who.cookie, entries);
    expect(answer.accepted).toEqual([]);
    expect(answer.onDeleted).toBeUndefined();
    expect(answer.rejected.map((r) => r.reason)).toEqual(["not_found", "not_found", "not_found", "not_found"]);
  };
  await learnsNothing(eve);
  walletRepo.removeMember(ann.walletId, bob.id);
  await learnsNothing(bob);
  expect(count("SELECT count(*) AS n FROM entry")).toBe(2);
});

describe("who was there when it was deleted", () => {
  /** Ann's card, deleted; and a way to put someone in her wallet some milliseconds after that. */
  async function deletedCard() {
    const { ann, bob } = await household();
    const card = await addCard(ann, { notes: "SECRET-NOTE" });
    const photoId = await upload(ann.cookie, card.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    await asUser(ann.cookie)(deleteCard, { id: card.id });
    const { at } = getDb().query("SELECT deleted_at AS at FROM card WHERE id = ?").get(card.id) as { at: string };
    const join = (who: { id: string }, msAfter: number) => walletRepo.addMember(ann.walletId, who.id, "member", new Date(Date.parse(at) + msAfter));
    return { ann, bob, card, photoId, join };
  }

  const canRestore = async (who: { cookie: string }, id: string) => {
    expect((await asUser(who.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([id]);
    expect(await asUser(who.cookie)(restoreCard, { id })).toEqual({ ok: true });
    expect((await snapshotOf(who)).cards).toHaveLength(1);
  };
  const cantRestore = async (who: { cookie: string }, id: string) => {
    expect(await asUser(who.cookie)(listDeletedCards)).toEqual([]);
    await expectSameRefusal(
      () => asUser(who.cookie)(restoreCard, { id }),
      () => asUser(who.cookie)(restoreCard, { id: random() })
    );
    expect(await snapshotOf(who)).toMatchObject({ cards: [], entries: [], audits: [], departures: [] });
  };

  test("someone invited afterwards gets an empty list and the refusal of a made-up card; its number, PIN, photo and notes stay closed", async () => {
    const { ann, card, photoId } = await deletedCard();
    const cat = await person("Cat");
    const { url } = await asUser(ann.cookie)(createInvite, { walletId: ann.walletId });
    await asUser(cat.cookie)(acceptInvite, { token: decodeURIComponent(new URL(url).pathname.split("/").pop()!) });
    await cantRestore(cat, card.id);
    expect(await revealPorts().pinOf(cat.id, card.id)).toBeNull();
    expect((await handlePhotoGet(photoRequest(cat.cookie, photoId), photoId)).status).toBe(404);
    expect(textOf(await snapshotOf(cat))).not.toMatch(/SECRET|7890|Coffee/);
    expect(count("SELECT count(*) AS n FROM audit WHERE action = 'restore_card'")).toBe(0);
  });

  test("someone there before can, and someone who joined at that very moment; a millisecond later can't", async () => {
    const { bob, card, join } = await deletedCard();
    const [cat, dan] = [await person("Cat"), await person("Dan")];
    join(cat, 0);
    join(dan, 1);
    await cantRestore(dan, card.id);
    await canRestore(cat, card.id);
    await asUser(cat.cookie)(deleteCard, { id: card.id });
    await canRestore(bob, card.id);
    // Dan was there for a later delete, so that one is his to undo.
    await asUser(bob.cookie)(deleteCard, { id: card.id });
    await canRestore(dan, card.id);
  });

  test("being an owner makes no difference: one who came later can't, even once nobody who can is left, and one who was there can", async () => {
    const { ann, bob, card, join } = await deletedCard();
    const cat = await person("Cat");
    join(cat, 1);
    walletRepo.setRole(ann.walletId, cat.id, "owner");
    await cantRestore(cat, card.id);
    walletRepo.setRole(ann.walletId, bob.id, "owner");
    expect((await asUser(bob.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([card.id]);
    walletRepo.removeMember(ann.walletId, ann.id);
    walletRepo.removeMember(ann.walletId, bob.id);
    await cantRestore(cat, card.id);
    // The card is kept, still deleted, and nothing says so to anyone.
    expect(count("SELECT count(*) AS n FROM card WHERE deleted_at IS NOT NULL")).toBe(1);
    expect(await revealPorts().pinOf(cat.id, card.id)).toBeNull();
  });

  test("someone removed and invited again counts from the second time, but a spend they made before is still taken", async () => {
    const { ann, bob, card, join } = await deletedCard();
    walletRepo.removeMember(ann.walletId, bob.id);
    join(bob, 1000);
    await cantRestore(bob, card.id);
    const spend = newEntry(card.id);
    expect(await post(bob.cookie, [spend])).toEqual({ accepted: [spend.id], rejected: [], onDeleted: [spend.id] });
    await cantRestore(bob, card.id);
    await asUser(ann.cookie)(restoreCard, { id: card.id });
    expect(balanceOf((await snapshotOf(bob)).entries)).toBe(5000 - 1240);
  });

  test("being there in one wallet doesn't count in another", async () => {
    const { ann, bob, card, join } = await deletedCard();
    const other = walletRepo.create("Other", ann.id);
    const second = await addCard({ ...ann, walletId: other.id });
    await asUser(ann.cookie)(deleteCard, { id: second.id });
    walletRepo.addMember(other.id, bob.id, "member", new Date(Date.now() + 1000));
    const cat = await person("Cat");
    join(cat, 1);
    expect((await asUser(bob.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([card.id]);
    expect((await asUser(ann.cookie)(listDeletedCards)).map((c) => c.id)).toEqual([second.id, card.id]);
    expect(await asUser(cat.cookie)(listDeletedCards)).toEqual([]);
    expect((await refusalOf(() => asUser(bob.cookie)(restoreCard, { id: second.id }))).status).toBe(404);
  });
});

test("while a card is deleted, every other request for it is refused and the snapshot leaves it out", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const photoId = await upload(ann.cookie, card.id);
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  for (const who of [ann, bob]) {
    const as = asUser(who.cookie);
    for (const call of [
      () => as(updateCard, { id: card.id, patch: { merchant: "X" } }),
      () => as(moveCard, { id: card.id, walletId: who.walletId }),
      () => as(setArchived, { id: card.id, archived: true }),
      () => as(deleteCard, { id: card.id }),
      () => routeCall(handlePhotoGet(photoRequest(who.cookie, photoId), photoId)),
      () => routeCall(handlePhotoDelete(photoRequest(who.cookie, photoId, "DELETE"), photoId)),
      () => routeCall(handlePhotoUpload(uploadRequest(who.cookie, card.id, "back", jpeg()), card.id)),
    ])
      expect(await refusalOf(call)).toEqual({ status: 404, message: "Not found" });
    // What Reveal PIN reads: null is its 404 (test/server/reveal.test.ts).
    expect(await revealPorts().pinOf(who.id, card.id)).toBeNull();
    expect(await snapshotOf(who)).toMatchObject({ cards: [], entries: [], audits: [] });
  }
});

test("a member's entries on a deleted card are checked as usual, stored, named, and count once it's back", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const other = await addCard(ann);
  const earlier = newEntry(card.id, { amountCents: 100 });
  await post(ann.cookie, [earlier]);
  await asUser(ann.cookie)(deleteCard, { id: card.id });

  const spend = newEntry(card.id);
  const undo = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: earlier.id });
  const bad = newEntry(card.id, { amountCents: 0 });
  const elsewhere = newEntry(other.id);
  const batch = [spend, undo, bad, elsewhere];
  const expected = {
    accepted: [spend.id, elsewhere.id, undo.id],
    rejected: [{ id: bad.id, reason: "amount_not_positive" }],
    onDeleted: [spend.id, undo.id],
  };
  expect(await post(bob.cookie, batch)).toEqual(expected);
  // The reply was lost: the same answer again, and nothing stored twice.
  expect(await post(bob.cookie, batch)).toEqual(expected);
  await asUser(ann.cookie)(restoreCard, { id: card.id });
  const { entries } = await snapshotOf(ann);
  expect(balanceOf(entries.filter((e) => e.cardId === card.id))).toBe(5000 - 1240);
  expect(await post(bob.cookie, batch)).toEqual({ ...expected, onDeleted: undefined });
});

test("a delete is told to whoever is in the wallet and was then, until the card is back or 90 days pass", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann, { merchant: "Myer", label: "Birthday" });
  await new Promise((resolve) => setTimeout(resolve, 5));
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  await new Promise((resolve) => setTimeout(resolve, 5));
  const cat = await person("Cat");
  walletRepo.addMember(ann.walletId, cat.id, "member");

  const line = { id: expect.any(String), action: "delete_card", name: "Myer (Birthday)", userId: ann.id, userName: "Ann", at: expect.any(String) };
  expect(await departuresOf(bob)).toEqual([line]);
  expect(await departuresOf(ann)).toEqual([line]);
  // Joined after: no line.
  expect(await departuresOf(cat)).toEqual([]);
  const old = (days: number) =>
    getDb()
      .query("UPDATE audit SET at = ?")
      .run(new Date(Date.now() - days * 86_400_000).toISOString());
  getDb().query("UPDATE wallet_member SET created_at = '2020-01-01T00:00:00.000Z'").run();
  old(89);
  expect(await departuresOf(bob)).toHaveLength(1);
  old(91);
  expect(await departuresOf(bob)).toEqual([]);
  // The line goes; the way back doesn't.
  await asUser(bob.cookie)(restoreCard, { id: card.id });
  expect((await snapshotOf(bob)).cards).toHaveLength(1);
  expect(await departuresOf(bob)).toEqual([]);
});

test("a move is told by the name the card had then, never where it went, and only while you can't see it", async () => {
  const { ann, bob, eve } = await household();
  const hidden = walletRepo.create("SURPRISE-PARTY", ann.id);
  const card = await addCard(ann, { merchant: "Myer", label: "Birthday" });
  await asUser(ann.cookie)(moveCard, { id: card.id, walletId: hidden.id });
  await asUser(ann.cookie)(updateCard, { id: card.id, patch: { merchant: "RENAMED-SINCE", label: "for Bob" } });

  const line = { id: expect.any(String), action: "move_card", name: "Myer (Birthday)", userId: ann.id, userName: "Ann", at: expect.any(String) };
  const bobs = await snapshotOf(bob);
  expect(bobs.departures).toEqual([line]);
  const text = JSON.stringify(bobs);
  for (const secret of ["SURPRISE-PARTY", hidden.id, card.id, "RENAMED-SINCE", "for Bob"]) expect(text).not.toContain(secret);
  // Ann can see it, so she has no line, and its own history doesn't say where it was.
  const anns = await snapshotOf(ann);
  expect(anns.departures).toEqual([]);
  expect(anns.audits).toEqual([{ id: expect.any(String), cardId: card.id, userId: ann.id, userName: "Ann", action: "move_card", at: expect.any(String) }]);
  expect(await departuresOf(eve)).toEqual([]);

  // Deleted in the wallet he isn't in: that is not his to know.
  await asUser(ann.cookie)(deleteCard, { id: card.id });
  expect(await departuresOf(bob)).toEqual([line]);
  expect(await asUser(bob.cookie)(listDeletedCards)).toEqual([]);
  expect((await post(bob.cookie, [newEntry(card.id)])).rejected).toMatchObject([{ reason: "not_found" }]);
  await asUser(ann.cookie)(restoreCard, { id: card.id });

  // Moved back, it's just a card again. Moved away twice, it's one line.
  await asUser(ann.cookie)(moveCard, { id: card.id, walletId: ann.walletId });
  expect(await departuresOf(bob)).toEqual([]);
  await asUser(ann.cookie)(moveCard, { id: card.id, walletId: hidden.id });
  expect(await departuresOf(bob)).toEqual([{ ...line, name: "RENAMED-SINCE (for Bob)" }]);
  // Out of the old wallet: no line about it.
  walletRepo.removeMember(ann.walletId, bob.id);
  expect(await departuresOf(bob)).toEqual([]);
});

test("a move made before the old wallet was recorded has no line", async () => {
  const { ann, bob } = await household();
  const hidden = walletRepo.create("Private", ann.id);
  const card = await addCard(ann);
  await asUser(ann.cookie)(moveCard, { id: card.id, walletId: hidden.id });
  getDb().exec("UPDATE audit SET from_wallet_id = NULL, card_name = NULL");
  expect(await departuresOf(bob)).toEqual([]);
});

test("the person who deleted a card can have left: the others still see who, and can restore it", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  await asUser(bob.cookie)(deleteCard, { id: card.id });
  walletRepo.removeMember(ann.walletId, bob.id);
  expect(await asUser(ann.cookie)(listDeletedCards)).toEqual([expect.objectContaining({ deletedByName: "Bob" })]);
  await asUser(ann.cookie)(restoreCard, { id: card.id });
  expect((await snapshotOf(ann)).cards).toHaveLength(1);
});
