// getSnapshot (docs/spec.md §6, §8): everything the user can see, and no PIN anywhere.
import { expect, test } from "vitest";
import walletRepo from "../../../src/db/models/wallet/repo";
import { deleteCard, setArchived } from "../../../src/server/fns/cards";
import { getSnapshot } from "../../../src/server/fns/snapshot";
import { asUser, useTempDataDir } from "../../helpers/server";
import { addCard, household, NUMBER, newEntry, PIN, post } from "./fixtures";

useTempDataDir();

test("the snapshot holds the user, their wallets, their cards with numbers, entries and audits", async () => {
  const { ann, bob, eve } = await household();
  const shared = await addCard(ann, { merchant: "Zebra Books" });
  const bobs = await addCard(bob, { merchant: "Apple Store" });
  await addCard(eve, { merchant: "Eve's secret card" });
  await post(bob.cookie, [newEntry(shared.id)]);

  const snapshot = await asUser(bob.cookie)(getSnapshot);
  expect(snapshot.me).toEqual({ id: bob.id, name: "Bob", isAdmin: false });
  expect(snapshot.wallets.map((w) => w.id).sort()).toEqual([ann.walletId, bob.walletId].sort());
  expect(snapshot.cards.map((c) => c.merchant)).toEqual(["Apple Store", "Zebra Books"]);
  expect(snapshot.cards.every((c) => c.number === NUMBER && c.hasPin)).toBe(true);
  expect(snapshot.entries.map((e) => e.cardId).sort()).toEqual([shared.id, shared.id, bobs.id].sort());
  expect(snapshot.audits).toEqual([]);
  expect(Date.parse(snapshot.serverTime)).not.toBeNaN();
  expect(JSON.stringify(snapshot)).not.toContain("Eve's secret card");
});

test("archived cards are in it; deleted cards and their entries are not", async () => {
  const { ann } = await household();
  const kept = await addCard(ann);
  const gone = await addCard(ann);
  await asUser(ann.cookie)(setArchived, { id: kept.id, archived: true });
  await asUser(ann.cookie)(deleteCard, { id: gone.id });
  const snapshot = await asUser(ann.cookie)(getSnapshot);
  expect(snapshot.cards.map((c) => [c.id, c.archivedAt !== null])).toEqual([[kept.id, true]]);
  expect(snapshot.entries.every((e) => e.cardId === kept.id)).toBe(true);
});

test("no PIN anywhere in the serialised snapshot, and no ciphertext either", async () => {
  const { ann, bob } = await household();
  // A PIN distinctive enough that no id, timestamp or amount contains it by chance.
  const pin = "Q7#x9!PIN";
  await addCard(ann, { pin });
  await addCard(ann, { pin: PIN });
  for (const who of [ann, bob]) {
    const text = JSON.stringify(await asUser(who.cookie)(getSnapshot));
    expect(text).not.toContain(pin);
    expect(text).not.toMatch(/"pin/i);
    expect(text).not.toContain("v1:");
  }
});

test("a deleted wallet's cards leave the snapshot", async () => {
  const { ann } = await household();
  await addCard(ann);
  walletRepo.softDelete(ann.walletId);
  const snapshot = await asUser(ann.cookie)(getSnapshot);
  expect(snapshot).toMatchObject({ wallets: [], cards: [], entries: [], audits: [] });
});
