// postEntries (docs/spec.md §5, §6): idempotent, validated per entry against
// the card's stored ledger, processed in ledger order.
import { expect, test } from "vitest";
import { balanceOf } from "../../../src/domain/ledger";
import { OTHER_USER_MESSAGE } from "../../../src/domain/sync";
import { getDb } from "../../../src/server/core/db";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { removeMember } from "../../../src/server/fns/wallets";
import { person } from "../../helpers/people";
import { refusalOf } from "../../helpers/refusal";
import { asUser, useTempDataDir } from "../../helpers/server";
import { addCard, household, newEntry, post } from "./fixtures";

useTempDataDir();

const entryCount = () => (getDb().query("SELECT count(*) AS n FROM entry").get() as { n: number }).n;

test("accepted entries are stored with the sender as author and count towards the balance", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id, { amountCents: 1240, note: "flat white" });
  const topup = newEntry(card.id, { kind: "topup", amountCents: 1000 });
  expect(await post(bob.cookie, [spend, topup])).toEqual({ accepted: [spend.id, topup.id], rejected: [] });
  const { entries } = await asUser(ann.cookie)(getSnapshot);
  expect(entries.find((e) => e.id === spend.id)).toEqual({ ...spend, createdBy: bob.id, createdByName: "Bob" });
  expect(balanceOf(entries)).toBe(5000 - 1240 + 1000);
});

test("sending the same entries again accepts them again and stores nothing twice", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const batch = [newEntry(card.id), newEntry(card.id)];
  const first = await post(ann.cookie, batch);
  expect(await post(ann.cookie, batch)).toEqual(first);
  expect(entryCount()).toBe(3);
});

test("a spend already stored is still accepted from its author once they can't see the card, and nothing new is", async () => {
  const { ann, bob, eve } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  const undone = newEntry(card.id);
  const undo = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: undone.id });
  // Stored, but say the reply never arrived.
  expect((await post(bob.cookie, [spend, undone, undo])).accepted).toHaveLength(3);
  await asUser(ann.cookie)(removeMember, { walletId: ann.walletId, userId: bob.id });

  const late = newEntry(card.id);
  const lateUndo = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  expect(await post(bob.cookie, [spend, undone, undo, late, lateUndo])).toEqual({
    accepted: [spend.id, undone.id, undo.id],
    rejected: [late, lateUndo].map(({ id }) => ({ id, reason: "not_found" })),
  });
  // Someone else's id, or his own on another card, gets a made-up card's answer.
  const elsewhere = { ...spend, cardId: crypto.randomUUID() };
  expect(await post(eve.cookie, [spend])).toEqual({ accepted: [], rejected: [{ id: spend.id, reason: "not_found" }] });
  expect(await post(bob.cookie, [elsewhere])).toEqual({ accepted: [], rejected: [{ id: spend.id, reason: "not_found" }] });
  expect(balanceOf((await asUser(ann.cookie)(getSnapshot)).entries)).toBe(5000 - 1240);
  expect((await asUser(bob.cookie)(getSnapshot)).entries).toEqual([]);
});

test("a failure part-way stores none of the batch, and a retry lands it all", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const batch = [newEntry(card.id), newEntry(card.id), newEntry(card.id)];
  // The third insert fails mid-batch, as a full disk or a crash would.
  getDb().exec(`CREATE TRIGGER fail_third BEFORE INSERT ON entry WHEN NEW.id = '${batch[2]!.id}' BEGIN SELECT RAISE(ABORT, 'forced'); END`);
  await expect(post(ann.cookie, batch)).rejects.toThrow();
  expect(entryCount()).toBe(1); // only the check: a backup must never catch half a batch
  getDb().exec("DROP TRIGGER fail_third");
  expect(await post(ann.cookie, batch)).toEqual({ accepted: batch.map((e) => e.id), rejected: [] });
  expect(entryCount()).toBe(4);
  expect(balanceOf((await asUser(ann.cookie)(getSnapshot)).entries)).toBe(5000 - 3 * 1240);
});

test("a retry that also carries rejected entries gets the same answer each time", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const good = newEntry(card.id);
  const bad = newEntry(card.id, { amountCents: 0 });
  const expected = { accepted: [good.id], rejected: [{ id: bad.id, reason: "amount_not_positive" }] };
  expect(await post(ann.cookie, [good, bad])).toEqual(expected);
  expect(await post(ann.cookie, [good, bad])).toEqual(expected);
});

test("each rejected entry comes back with its own reason", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  const voidIt = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  expect((await post(ann.cookie, [spend, voidIt])).accepted).toHaveLength(2);

  const cases = {
    amount_not_positive: newEntry(card.id, { amountCents: -5 }),
    amount_negative: newEntry(card.id, { kind: "check", amountCents: -1 }),
    unexpected_ref: newEntry(card.id, { kind: "topup", amountCents: 1, refEntryId: spend.id }),
    void_amount_not_zero: newEntry(card.id, { kind: "void", amountCents: 1, refEntryId: spend.id }),
    void_missing_ref: newEntry(card.id, { kind: "void", amountCents: 0 }),
    void_target_not_found: newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: crypto.randomUUID() }),
    void_of_void: newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: voidIt.id }),
    void_target_already_voided: newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id }),
    not_found: newEntry(crypto.randomUUID()),
  };
  const result = await post(ann.cookie, Object.values(cases));
  expect(result.accepted).toEqual([]);
  expect(Object.fromEntries(result.rejected.map((r) => [r.id, r.reason]))).toEqual(
    Object.fromEntries(Object.entries(cases).map(([reason, e]) => [e.id, reason]))
  );
});

test("a spend and its void sent together both land, whatever order they arrive in", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  const undo = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  expect(await post(ann.cookie, [undo, spend])).toEqual({ accepted: [spend.id, undo.id], rejected: [] });
  expect(balanceOf((await asUser(ann.cookie)(getSnapshot)).entries)).toBe(5000);
});

test("an undo whose clock reads earlier than its spend still lands with it", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const undo = newEntry(card.id, { kind: "void", amountCents: 0 });
  const spend = newEntry(card.id);
  undo.refEntryId = spend.id;
  expect(await post(ann.cookie, [spend, undo])).toEqual({ accepted: [spend.id, undo.id], rejected: [] });
  expect(balanceOf((await asUser(ann.cookie)(getSnapshot)).entries)).toBe(5000);
});

test("two voids of one entry in one batch: the first lands, the second is already voided", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  const first = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  const second = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  expect(await post(ann.cookie, [second, spend, first])).toEqual({
    accepted: [spend.id, first.id],
    rejected: [{ id: second.id, reason: "void_target_already_voided" }],
  });
});

test("another member may void your entry; it is recorded under their name", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  await post(ann.cookie, [spend]);
  const undo = newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id });
  expect((await post(bob.cookie, [undo])).accepted).toEqual([undo.id]);
  const stored = (await asUser(ann.cookie)(getSnapshot)).entries.find((e) => e.id === undo.id);
  expect(stored).toMatchObject({ createdBy: bob.id, createdByName: "Bob" });
});

test("the same id from another member is not taken as a retry", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  await post(ann.cookie, [spend]);
  expect(await post(bob.cookie, [spend])).toEqual({ accepted: [], rejected: [{ id: spend.id, reason: "not_found" }] });
});

test("occurred_at is kept in canonical ISO form, so the database orders as the ledger does", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const e = newEntry(card.id, { occurredAt: "2027-03-12T10:00:00Z" });
  await post(ann.cookie, [e]);
  expect(getDb().query("SELECT occurred_at FROM entry WHERE id = ?").get(e.id)).toEqual({ occurred_at: "2027-03-12T10:00:00.000Z" });
});

test("a batch is at most 200 entries", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  await expect(
    post(
      ann.cookie,
      Array.from({ length: 201 }, () => newEntry(card.id))
    )
  ).rejects.toThrow();
});

test("a batch someone else logged is refused whole, stored for nobody, and accepted once its author sends it", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const batch = [newEntry(card.id), newEntry(card.id)];
  // Ann's queue, sent after Bob signed in on her phone. He is in the wallet too.
  expect(await refusalOf(() => post(bob.cookie, batch, ann.id))).toEqual({ status: 409, message: OTHER_USER_MESSAGE });
  expect(entryCount()).toBe(1);

  const accepted = { accepted: batch.map((e) => e.id), rejected: [] };
  expect(await post(ann.cookie, batch, ann.id)).toEqual(accepted);
  // Already stored makes no difference to Bob, and Ann's retry is still recognised.
  expect(await refusalOf(() => post(bob.cookie, batch, ann.id))).toEqual({ status: 409, message: OTHER_USER_MESSAGE });
  expect(await post(ann.cookie, batch, ann.id)).toEqual(accepted);
  const { entries } = await asUser(ann.cookie)(getSnapshot);
  expect(entries.filter((e) => e.kind === "spend").map((e) => e.createdByName)).toEqual(["Ann", "Ann"]);
});

test("saying who logged a batch never decides its author, and signed out it is still a 401", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const spend = newEntry(card.id);
  expect(await post(bob.cookie, [spend])).toEqual({ accepted: [spend.id], rejected: [] });
  const { entries } = await asUser(ann.cookie)(getSnapshot);
  expect(entries.find((e) => e.id === spend.id)?.createdBy).toBe(bob.id);
  expect(await refusalOf(() => post("", [newEntry(card.id)], ann.id))).toMatchObject({ status: 401 });
});
