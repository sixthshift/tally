// The real phone sync code against the real server (docs/spec.md §6): spends
// waiting on Bob's phone when Ann deletes, or moves away, the card they're on,
// or deletes its whole wallet.
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createLocalClient, type LocalClient } from "../../src/client/localClient";
import { openTallyDb } from "../../src/client/store/db";
import { snapshotView } from "../../src/client/store/view";
import type { Rejection, SavedToDeleted } from "../../src/client/sync/engine";
import { classifyTransportError, TransportError } from "../../src/client/sync/port";
import walletRepo from "../../src/db/models/wallet/repo";
import { deleteCard, moveCard, restoreCard } from "../../src/server/fns/cards";
import { postEntries } from "../../src/server/fns/entries";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { deleteWallet, restoreWallet } from "../../src/server/fns/wallets";
import { type Person, person } from "../helpers/people";
import { asUser, useTempDataDir } from "../helpers/server";
import { addCard, household } from "../server/cards/fixtures";
import { fakeEnvironment, freshIndexedDb, settle } from "./fakes";

useTempDataDir();
beforeEach(freshIndexedDb);
const clients: LocalClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.stopSync();
});

/** `who`'s phone, with its own storage, talking to the real server functions. */
async function phoneOf(who: Person) {
  let online = true;
  const answer = <T>(call: Promise<T>) =>
    call.catch((error: unknown) => {
      throw new TransportError(classifyTransportError(error), { cause: error });
    });
  const client = createLocalClient({
    transport: {
      postEntries: (batch) => answer(asUser(who.cookie)(postEntries, batch)),
      getSnapshot: () => answer(asUser(who.cookie)(getSnapshot)),
    },
    isOnline: () => online,
    storeOptions: { requestPersistence: () => {}, open: () => openTallyDb(who.name) },
  });
  clients.push(client);
  const rejected: Rejection[] = [];
  const onDeleted: SavedToDeleted[] = [];
  client.onRejected((rejections) => rejected.push(...rejections));
  client.onSavedToDeleted((saved) => onDeleted.push(...saved));
  client.startSync(fakeEnvironment().env, who.id);
  await client.engine.sync();
  const view = () => snapshotView(client.store.getState(), "2027-03-12");
  return {
    client,
    rejected,
    onDeleted,
    view,
    goOffline: () => {
      online = false;
    },
    async sync() {
      online = true;
      await client.engine.sync();
      await settle();
    },
    spend: (cardId: string, amountCents: number) => client.logEntry({ cardId, kind: "spend", amountCents }),
    waiting: () => client.store.getState().outbox.length,
    balance: (cardId: string) => view().cards.find((card) => card.id === cardId)?.balanceCents,
  };
}

test("Ann deletes a card Bob has spent on offline: both spends are stored, he is told, and a restore shows the true balance", async () => {
  const { ann, bob } = await household();
  const myer = await addCard(ann, { merchant: "Myer" });
  const coles = await addCard(ann, { merchant: "Coles" });
  const anns = await phoneOf(ann);
  const bobs = await phoneOf(bob);
  bobs.goOffline();
  await bobs.spend(myer.id, 1240);
  await bobs.spend(coles.id, 500);
  await asUser(ann.cookie)(deleteCard, { id: myer.id });

  // Until he syncs, nothing has changed for him.
  expect(bobs.balance(myer.id)).toBe(3760);
  await bobs.sync();
  expect(bobs.waiting()).toBe(0);
  expect(bobs.rejected).toEqual([]);
  expect(bobs.onDeleted).toMatchObject([{ entry: { kind: "spend", amountCents: 1240 }, card: { merchant: "Myer" } }]);
  expect(bobs.balance(myer.id)).toBeUndefined();
  expect(bobs.balance(coles.id)).toBe(4500);
  expect(bobs.view().departures).toMatchObject([{ action: "delete_card", name: "Myer", userName: "Ann" }]);

  await asUser(ann.cookie)(restoreCard, { id: myer.id });
  await Promise.all([anns.sync(), bobs.sync()]);
  for (const phone of [anns, bobs]) {
    expect(phone.balance(myer.id)).toBe(3760);
    expect(phone.balance(coles.id)).toBe(4500);
    expect(phone.view().departures).toEqual([]);
  }
  expect(bobs.onDeleted).toHaveLength(1);
});

test("Ann moves it to her own wallet instead: Bob's other spend is stored, the one on it is refused, and his line names Ann but no wallet", async () => {
  const { ann, bob } = await household();
  const hidden = walletRepo.create("Ann's private wallet", ann.id);
  const myer = await addCard(ann, { merchant: "Myer" });
  const coles = await addCard(ann, { merchant: "Coles" });
  const bobs = await phoneOf(bob);
  bobs.goOffline();
  await bobs.spend(myer.id, 1240);
  await bobs.spend(coles.id, 500);
  await asUser(ann.cookie)(moveCard, { id: myer.id, walletId: hidden.id });
  await bobs.sync();
  expect(bobs.waiting()).toBe(0);
  expect(bobs.onDeleted).toEqual([]);
  expect(bobs.rejected).toMatchObject([{ reason: "not_found", card: { merchant: "Myer" } }]);
  expect(bobs.balance(coles.id)).toBe(4500);
  expect(bobs.view().departures).toMatchObject([{ action: "move_card", name: "Myer", userName: "Ann" }]);
  expect(JSON.stringify(bobs.client.store.getState())).not.toContain("private wallet");
  expect((await asUser(ann.cookie)(getSnapshot)).entries.filter((e) => e.cardId === myer.id)).toHaveLength(1);
});

test("Ann deletes the wallet and restores it: a phone that synced meanwhile gets its cards back, one that didn't never lost them, and both late spends count once", async () => {
  const { ann, bob } = await household();
  const cat = await person("Cat");
  walletRepo.addMember(ann.walletId, cat.id, "member");
  const myer = await addCard(ann, { merchant: "Myer" });
  const [bobs, cats] = [await phoneOf(bob), await phoneOf(cat)];
  bobs.goOffline();
  cats.goOffline();
  await bobs.spend(myer.id, 1240);
  await cats.spend(myer.id, 100);
  await asUser(ann.cookie)(deleteWallet, { walletId: ann.walletId });
  await bobs.sync();
  expect(bobs.waiting()).toBe(0);
  expect(bobs.rejected).toEqual([]);
  expect(bobs.onDeleted).toMatchObject([{ entry: { amountCents: 1240 }, card: { merchant: "Myer" } }]);
  expect(bobs.view().cards).toEqual([]);
  expect(bobs.view().wallets.map((w) => w.id)).toEqual([bob.walletId]);
  expect(cats.balance(myer.id)).toBe(4900);

  await asUser(ann.cookie)(restoreWallet, { walletId: ann.walletId });
  await cats.sync();
  await bobs.sync();
  for (const phone of [bobs, cats]) {
    expect(phone.balance(myer.id)).toBe(5000 - 1240 - 100);
    expect(phone.waiting()).toBe(0);
    expect(phone.rejected).toEqual([]);
  }
  expect(cats.onDeleted).toEqual([]);
});
