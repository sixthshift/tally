// Adding, editing, moving, archiving and deleting cards (docs/spec.md §3.2, §3.4, §8).
import { expect, test } from "vitest";
import { balanceOf } from "../../../src/domain/ledger";
import { getDb } from "../../../src/server/core/db";
import { createCard, deleteCard, moveCard, setArchived, updateCard } from "../../../src/server/fns/cards";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { person } from "../../helpers/people";
import { refusalOf } from "../../helpers/refusal";
import { asUser, useTempDataDir } from "../../helpers/server";
import { addCard, household, NUMBER } from "./fixtures";

useTempDataDir();

test("createCard stores the card and its opening balance as the first check, and returns its view", async () => {
  const { ann } = await household();
  const card = await addCard(ann, { label: "  Birthday from Mum ", expiresOn: "2027-03-12", balanceUrl: "" });
  expect(card).toEqual({
    id: expect.any(String),
    walletId: ann.walletId,
    merchant: "Coffee Co",
    label: "Birthday from Mum",
    number: NUMBER,
    hasPin: true,
    barcode: "code128",
    currency: "AUD",
    expiresOn: "2027-03-12",
    noExpiry: false,
    balanceUrl: null,
    notes: null,
    archivedAt: null,
    photos: [],
    createdAt: expect.any(String),
    updatedAt: expect.any(String),
  });
  const snapshot = await asUser(ann.cookie)(getSnapshot);
  expect(snapshot.entries).toEqual([
    expect.objectContaining({ cardId: card.id, kind: "check", amountCents: 5000, refEntryId: null, createdBy: ann.id, createdByName: "Ann" }),
  ]);
  expect(balanceOf(snapshot.entries)).toBe(5000);
  expect(getDb().query("SELECT number_last4 FROM card").get()).toEqual({ number_last4: "7890" });
});

test("a card needs only a merchant and a balance", async () => {
  const ann = await person("Ann");
  const card = await asUser(ann.cookie)(createCard, { merchant: "Books", walletId: ann.walletId, balanceCents: 0 } as never);
  expect(card).toMatchObject({ merchant: "Books", number: null, hasPin: false, expiresOn: null });
});

test("an add request from before the expiry question is accepted, and stored as not recorded", async () => {
  const ann = await person("Ann");
  // What the old form sent when nobody touched its "No expiry" default.
  expect(await addCard(ann, { expiresOn: null })).toMatchObject({ expiresOn: null, noExpiry: false });
  expect(await addCard(ann, { expiresOn: "2027-03-12" })).toMatchObject({ expiresOn: "2027-03-12", noExpiry: false });
});

test("expiry switches between a date, no expiry and not recorded, each clearing the last", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann, { noExpiry: true });
  expect(card).toMatchObject({ expiresOn: null, noExpiry: true });
  const edit = (patch: object) => asUser(ann.cookie)(updateCard, { id: card.id, patch });
  // A date alone, as the old form sends it, takes "no expiry" away.
  expect(await edit({ expiresOn: "2027-03-12" })).toMatchObject({ expiresOn: "2027-03-12", noExpiry: false });
  expect(await edit({ noExpiry: true })).toMatchObject({ expiresOn: null, noExpiry: true });
  expect(await edit({ expiresOn: null, noExpiry: false })).toMatchObject({ expiresOn: null, noExpiry: false });
  expect(await edit({ expiresOn: "2027-04-01", noExpiry: false })).toMatchObject({ expiresOn: "2027-04-01", noExpiry: false });
  expect(await edit({ expiresOn: null, noExpiry: false })).toMatchObject({ expiresOn: null, noExpiry: false });
  expect(await edit({ expiresOn: null, noExpiry: true })).toMatchObject({ expiresOn: null, noExpiry: true });
  // Editing something else leaves the answer alone.
  expect(await edit({ label: "From Mum" })).toMatchObject({ label: "From Mum", expiresOn: null, noExpiry: true });
  expect((await asUser(ann.cookie)(getSnapshot)).cards[0]).toMatchObject({ expiresOn: null, noExpiry: true });
});

test("an old edit that only clears the date never becomes a definite no expiry", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann, { expiresOn: "2027-03-12" });
  expect(await asUser(ann.cookie)(updateCard, { id: card.id, patch: { expiresOn: null } })).toMatchObject({ expiresOn: null, noExpiry: false });
});

test("a date and no expiry together are refused, on add and on edit, and nothing changes", async () => {
  const ann = await person("Ann");
  const both = { expiresOn: "2027-03-12", noExpiry: true };
  expect(await refusalOf(() => addCard(ann, both))).toBeDefined();
  expect(getDb().query("SELECT count(*) AS n FROM card").get()).toEqual({ n: 0 });
  const card = await addCard(ann, { noExpiry: true });
  expect(await refusalOf(() => asUser(ann.cookie)(updateCard, { id: card.id, patch: both }))).toBeDefined();
  expect((await asUser(ann.cookie)(getSnapshot)).cards[0]).toMatchObject({ expiresOn: null, noExpiry: true });
});

test("the card and its check are written together: if the check fails, there is no card", async () => {
  const ann = await person("Ann");
  getDb().exec("CREATE TRIGGER no_entries BEFORE INSERT ON entry BEGIN SELECT RAISE(ABORT, 'forced'); END");
  await expect(addCard(ann)).rejects.toThrow();
  expect(getDb().query("SELECT count(*) AS n FROM card").get()).toEqual({ n: 0 });
});

test("updateCard changes only the fields it is given; null clears one; the balance can't be edited", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann, { notes: "works at all Westfield stores" });
  const as = asUser(bob.cookie);
  const edited = await as(updateCard, { id: card.id, patch: { merchant: "Coffee Company", pin: null, number: "1111 2222" } });
  expect(edited).toMatchObject({ merchant: "Coffee Company", hasPin: false, number: "11112222", notes: "works at all Westfield stores" });
  expect(edited.updatedAt >= card.updatedAt).toBe(true);
  expect((await as(updateCard, { id: card.id, patch: { number: null } })).number).toBeNull();
  // The patch schema has no balance or wallet: they are stripped, not applied.
  const again = await as(updateCard, { id: card.id, patch: { balanceCents: 1, walletId: bob.walletId } as never });
  expect(again.walletId).toBe(ann.walletId);
  expect(balanceOf((await as(getSnapshot)).entries)).toBe(5000);
});

test("moveCard moves a card, with its entries, to another wallet you're in, and audits it", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  const moved = await asUser(bob.cookie)(moveCard, { id: card.id, walletId: bob.walletId });
  expect(moved.walletId).toBe(bob.walletId);
  const bobs = await asUser(bob.cookie)(getSnapshot);
  expect(bobs.entries.map((e) => e.cardId)).toEqual([card.id]);
  expect(bobs.audits).toEqual([expect.objectContaining({ cardId: card.id, userId: bob.id, userName: "Bob", action: "move_card" })]);
  // Ann isn't in Bob's wallet, so the card has left her view.
  expect((await asUser(ann.cookie)(getSnapshot)).cards).toEqual([]);
});

test("moving a card to the wallet it is in changes nothing", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  expect((await asUser(ann.cookie)(moveCard, { id: card.id, walletId: ann.walletId })).walletId).toBe(ann.walletId);
  expect((await asUser(ann.cookie)(getSnapshot)).audits).toEqual([]);
});

test("setArchived archives and unarchives, keeping the first archive time", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann);
  const as = asUser(ann.cookie);
  const archived = await as(setArchived, { id: card.id, archived: true });
  expect(archived.archivedAt).toEqual(expect.any(String));
  expect((await as(setArchived, { id: card.id, archived: true })).archivedAt).toBe(archived.archivedAt);
  expect((await as(setArchived, { id: card.id, archived: false })).archivedAt).toBeNull();
});

test("the server never archives a card by itself: an empty or expired card keeps archived_at null", async () => {
  const ann = await person("Ann");
  const card = await addCard(ann, { balanceCents: 0, expiresOn: "2020-01-01" });
  expect(card.archivedAt).toBeNull();
  expect((await asUser(ann.cookie)(getSnapshot)).cards[0]!.archivedAt).toBeNull();
});

test("deleteCard is a soft delete with an audit row; the card leaves the snapshot", async () => {
  const { ann, bob } = await household();
  const card = await addCard(ann);
  expect(await asUser(bob.cookie)(deleteCard, { id: card.id })).toEqual({ ok: true });
  expect((await asUser(ann.cookie)(getSnapshot)).cards).toEqual([]);
  expect(getDb().query("SELECT deleted_at IS NOT NULL AS deleted FROM card").get()).toEqual({ deleted: 1 });
  expect(getDb().query("SELECT user_id, action, card_id FROM audit").all()).toEqual([{ user_id: bob.id, action: "delete_card", card_id: card.id }]);
  expect(getDb().query("SELECT count(*) AS n FROM entry").get()).toEqual({ n: 1 });
});

test("inputs are validated", async () => {
  const ann = await person("Ann");
  const as = asUser(ann.cookie);
  expect(await refusalOf(() => as(createCard, { merchant: "", walletId: ann.walletId, balanceCents: 1 } as never))).toBeDefined();
  expect(await refusalOf(() => as(createCard, { merchant: "X", walletId: ann.walletId, balanceCents: -1 } as never))).toBeDefined();
  expect(await refusalOf(() => as(createCard, { merchant: "X", walletId: ann.walletId, balanceCents: 1.5 } as never))).toBeDefined();
  expect(await refusalOf(() => as(updateCard, { id: "not-a-uuid", patch: {} } as never))).toBeDefined();
  expect(await refusalOf(() => as(setArchived, { id: crypto.randomUUID(), archived: "yes" } as never))).toBeDefined();
});
