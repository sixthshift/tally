// The phone's sync (docs/spec.md §6) end to end over fake-indexeddb and a fake
// server: offline spends, batches, refusals, user switches, 401s, concurrent
// triggers, backoff, and the sign-out wipe.
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLocalClient, EntryRefusedError, type LocalClient } from "../../src/client/localClient";
import { DB_NAME, STORE_NAMES } from "../../src/client/store/db";
import { snapshotView } from "../../src/client/store/view";
import { backoffDelay, FIRST_BACKOFF_MS, MAX_BACKOFF_MS, MAX_BATCH, type Rejection, SYNC_INTERVAL_MS, SYNC_TIMEOUT_MS } from "../../src/client/sync/engine";
import { TransportError } from "../../src/client/sync/port";
import { syncLineCopy } from "../../src/components/shell/SyncLine";
import type { Snapshot } from "../../src/domain/sync";
import { ANN, BOB, card, check, fakeEnvironment, fakeServer, freshIndexedDb, refuseStorageWrites, settle } from "./fakes";

const TODAY = "2026-10-24";

let online = true;
const clients: LocalClient[] = [];

function phone(server: ReturnType<typeof fakeServer>, { now, storageOpens = true }: { now?: () => Date; storageOpens?: boolean } = {}) {
  const client = createLocalClient({
    transport: server.transport,
    isOnline: () => online,
    now,
    storeOptions: { requestPersistence: () => {}, ...(storageOpens ? {} : { open: () => Promise.reject(new Error("storage is blocked")) }) },
  });
  clients.push(client);
  const env = fakeEnvironment();
  const rejected: Rejection[] = [];
  client.onRejected((rejections) => rejected.push(...rejections));
  return {
    client,
    env,
    rejected,
    state: () => client.store.getState(),
    view: () => snapshotView(client.store.getState(), TODAY),
    balance: (cardId: string) => snapshotView(client.store.getState(), TODAY).cards.find((c) => c.id === cardId)?.balanceCents,
    /** Start syncing as `userId` and wait for the open sync to finish. */
    async start(userId: string) {
      client.startSync(env.env, userId);
      await idle(client);
    },
    idle: () => idle(client),
  };
}

/** Wait until no sync is running and IndexedDB has caught up. */
async function idle(client: LocalClient): Promise<void> {
  for (let i = 0; i < 200; i++) {
    await settle();
    if (!client.store.getState().syncing) return;
  }
  throw new Error("sync never finished");
}

function goOffline(p: ReturnType<typeof phone>) {
  online = false;
  p.env.goOffline();
}

async function goOnline(p: ReturnType<typeof phone>) {
  online = true;
  p.env.goOnline();
  await p.idle();
}

/** Every record in every object store, read straight from IndexedDB. */
async function everyRecord(): Promise<{ stores: string[]; records: unknown[] }> {
  const db = await openDB(DB_NAME);
  const stores = [...db.objectStoreNames];
  const records: unknown[] = [];
  for (const name of stores) records.push(...(await db.getAll(name)));
  db.close();
  return { stores, records };
}

beforeEach(() => {
  online = true;
  freshIndexedDb();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.stopSync();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("offline writes", () => {
  test("an offline spend counts at once, survives a reload, and reaches the server on reconnect", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    expect(p.balance(myer.id)).toBe(5000);
    expect(p.state().lastSyncedAt).toBeDefined();

    goOffline(p);
    expect(p.state()).toMatchObject({ online: false, error: "offline" });
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240, note: " coffee " });
    expect(spend).toMatchObject({ kind: "spend", amountCents: 1240, note: "coffee", createdBy: ANN.id, createdByName: "Ann" });
    expect(p.balance(myer.id)).toBe(3760);
    expect(p.state().outbox).toHaveLength(1);
    await p.idle();
    expect(server.posted).toHaveLength(0);

    // A reload: a new client over the same IndexedDB finds the copy and the outbox.
    p.client.stopSync();
    const reloaded = phone(server);
    await reloaded.client.store.load();
    expect(reloaded.balance(myer.id)).toBe(3760);
    expect(reloaded.state().outbox.map((e) => e.id)).toEqual([spend.id]);
    expect(reloaded.view().entriesFor(myer.id)[0]).toMatchObject({ id: spend.id, pending: true, balanceAfterCents: 3760 });

    online = true;
    reloaded.client.startSync(reloaded.env.env, ANN.id);
    await reloaded.idle();
    expect(server.entries.map((e) => e.id)).toContain(spend.id);
    expect(reloaded.state().outbox).toEqual([]);
    expect(reloaded.state().error).toBeUndefined();
    expect(reloaded.balance(myer.id)).toBe(3760);
    expect(reloaded.view().entriesFor(myer.id)[0]).toMatchObject({ id: spend.id, pending: false });
    expect((await everyRecord()).records.filter((r) => (r as { id?: string }).id === spend.id)).toHaveLength(0);
  });

  test("two queued spends and a void go up in one batch, in the order they were logged", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);

    const first = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });
    const second = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 500 });
    const undo = await p.client.logEntry({ cardId: myer.id, kind: "void", amountCents: 0, refEntryId: first.id });
    expect(p.balance(myer.id)).toBe(4500);

    await goOnline(p);
    expect(server.posted).toHaveLength(1);
    expect(server.posted[0]!.map((e) => e.id)).toEqual([first.id, second.id, undo.id]);
    // What goes up carries no author: the session decides that.
    expect(server.posted[0]![0]).not.toHaveProperty("createdBy");
    expect(p.state().outbox).toEqual([]);
    expect(p.balance(myer.id)).toBe(4500);
    const rows = p.view().entriesFor(myer.id);
    expect(rows.find((r) => r.id === first.id)).toMatchObject({ voided: true, voidedBy: "Ann" });
  });

  test(`more than ${MAX_BATCH} queued entries go up in batches of ${MAX_BATCH}`, async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 100_000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    for (let i = 0; i < MAX_BATCH + 5; i++) await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1 });
    await goOnline(p);
    expect(server.posted.map((batch) => batch.length)).toEqual([MAX_BATCH, 5]);
    expect(p.balance(myer.id)).toBe(100_000 - MAX_BATCH - 5);
  });

  test("an entry the ledger would refuse is refused before it is queued", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await expect(p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 })).rejects.toMatchObject({ reason: "no_local_copy" });
    await p.start(ANN.id);
    await expect(p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 0 })).rejects.toBeInstanceOf(EntryRefusedError);
    await expect(p.client.logEntry({ cardId: crypto.randomUUID(), kind: "spend", amountCents: 100 })).rejects.toMatchObject({ reason: "unknown_card" });
    await expect(p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100, note: "x".repeat(201) })).rejects.toMatchObject({
      reason: "note_too_long",
    });
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    const undo = await p.client.logEntry({ cardId: myer.id, kind: "void", amountCents: 0, refEntryId: spend.id });
    await expect(p.client.logEntry({ cardId: myer.id, kind: "void", amountCents: 0, refEntryId: undo.id })).rejects.toMatchObject({ reason: "void_of_void" });
    expect(p.state().outbox.length + server.entries.length).toBe(3);
  });
});

describe("refusals", () => {
  test("a refused entry is dropped from the outbox and the view, and reported with its card", async () => {
    const myer = card("Myer");
    const start = check(myer.id, 5000);
    const server = fakeServer({ cards: [myer], entries: [start] });
    const p = phone(server);
    await p.start(ANN.id);
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });
    await p.idle();
    expect(server.entries.map((e) => e.id)).toContain(spend.id);

    // Ann undoes the spend offline; meanwhile Bob already undid it on his phone.
    goOffline(p);
    server.entries.push({ ...check(myer.id, 0, BOB), kind: "void", refEntryId: spend.id, occurredAt: new Date().toISOString() });
    const undo = await p.client.logEntry({ cardId: myer.id, kind: "void", amountCents: 0, refEntryId: spend.id });
    expect(p.balance(myer.id)).toBe(5000);

    await goOnline(p);
    expect(p.rejected).toHaveLength(1);
    expect(p.rejected[0]).toMatchObject({ entry: { id: undo.id }, reason: "void_target_already_voided", card: { merchant: "Myer" } });
    expect(p.state().outbox).toEqual([]);
    expect(
      p
        .view()
        .entriesFor(myer.id)
        .some((r) => r.id === undo.id)
    ).toBe(false);
    expect(p.balance(myer.id)).toBe(5000);
  });

  test("a spend on a card moved out of sight meanwhile is refused, and the toast can still name the card", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });
    server.deleteCard(myer.id);
    await goOnline(p);
    expect(p.rejected).toMatchObject([{ reason: "not_found", card: { merchant: "Myer" } }]);
    expect(p.view().cards).toEqual([]);
  });
});

describe("who the copy belongs to", () => {
  test("signing in as someone else wipes the old copy and its outbox before anything is sent", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });

    online = true;
    server.as(BOB);
    await p.start(BOB.id);
    expect(server.posted).toEqual([]);
    expect(p.state()).toMatchObject({ userId: BOB.id, outbox: [] });
    expect(p.view().me).toMatchObject({ id: BOB.id, name: "Bob" });
    expect(p.balance(myer.id)).toBe(5000);
  });

  test("a snapshot for a different user than the stored one replaces the copy", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    // The session changed under the engine (another tab signed in as Bob).
    server.as(BOB);
    await p.client.syncNow();
    expect(p.state().userId).toBe(BOB.id);
    const { records } = await everyRecord();
    expect(records).toContainEqual({ userId: BOB.id, lastSyncedAt: expect.any(String), revision: expect.any(String) });
  });
});

describe("failures", () => {
  test("a 401 says signed-out, keeps the local copy and its outbox, and makes it read-only", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });

    server.fail("signed-out");
    await goOnline(p);
    expect(p.state().error).toBe("signed-out");
    expect(p.state().outbox).toHaveLength(1);
    expect(p.balance(myer.id)).toBe(4000);
    await expect(p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1 })).rejects.toMatchObject({ reason: "signed_out" });

    // Signing back in as Ann sends what waited.
    server.fail("ok");
    p.client.stopSync();
    await p.start(ANN.id);
    expect(p.state().error).toBeUndefined();
    expect(p.state().outbox).toEqual([]);
  });

  test("no answer with a network says unreachable; no network says offline and doesn't try", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer] });
    const p = phone(server);
    server.fail("network");
    await p.start(ANN.id);
    expect(p.state().error).toBe("unreachable");
    expect(p.state().snapshot).toBeUndefined();

    online = false;
    const pulls = server.pulls();
    await p.client.syncNow();
    expect(p.state().error).toBe("offline");
    expect(server.pulls()).toBe(pulls);
  });

  test("repeated failures back off, never past five minutes, and coming online goes at once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(backoffDelay)).toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 160_000, MAX_BACKOFF_MS, MAX_BACKOFF_MS]);

    const myer = card("Myer");
    const server = fakeServer({ cards: [myer] });
    const p = phone(server);
    server.fail("server");
    await p.start(ANN.id);
    expect(p.client.engine.failures()).toBe(1);

    // Inside the wait, the tick is skipped.
    let pulls = server.pulls();
    await p.client.engine.trigger("interval");
    expect(server.pulls()).toBe(pulls);

    // When the wait ends, a retry goes by itself.
    vi.advanceTimersByTime(FIRST_BACKOFF_MS);
    await p.idle();
    expect(server.pulls()).toBe(pulls + 1);
    expect(p.client.engine.failures()).toBe(2);

    // Coming online doesn't wait.
    pulls = server.pulls();
    server.fail("ok");
    await goOnline(p);
    expect(server.pulls()).toBe(pulls + 1);
    expect(p.client.engine.failures()).toBe(0);
    expect(p.state().error).toBeUndefined();
  });

  test.each(["a new spend", "coming back to the app"])("%s goes at once after seven failures, and starts the waits again", async (what) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    const spend = () => p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    server.fail("network");
    await spend();
    await p.idle();
    for (let failures = p.client.engine.failures(); failures < 7; failures++) {
      vi.advanceTimersByTime(backoffDelay(failures));
      await p.idle();
    }
    expect(p.client.engine.failures()).toBe(7);

    const act = async () => {
      if (what === "a new spend") await spend();
      else p.env.setVisible(true);
      await p.idle();
    };
    // Still failing: it was tried at once, and the next wait is the first one again.
    const tries = server.posted.length;
    await act();
    expect(server.posted).toHaveLength(tries + 1);
    expect(p.client.engine.failures()).toBe(1);

    server.fail("ok");
    await act();
    expect(p.state()).toMatchObject({ outbox: [], error: undefined });
  });

  test("a spend logged while a failing sync is still out also starts the waits again", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    server.fail("network");
    const release = server.hold();
    const running = p.client.syncNow();
    await settle();
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    release();
    await running;
    await p.idle();
    expect(server.posted).toHaveLength(1);
    expect(p.client.engine.failures()).toBe(1);
  });

  test("the 60-second tick syncs while visible, and not while hidden", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer] });
    const p = phone(server);
    await p.start(ANN.id);
    const pulls = server.pulls();

    vi.advanceTimersByTime(SYNC_INTERVAL_MS);
    await p.idle();
    expect(server.pulls()).toBe(pulls + 1);

    p.env.setVisible(false);
    vi.advanceTimersByTime(SYNC_INTERVAL_MS * 3);
    await p.idle();
    expect(server.pulls()).toBe(pulls + 1);

    p.env.setVisible(true);
    await p.idle();
    expect(server.pulls()).toBe(pulls + 2);
  });
});

describe("one sync at a time", () => {
  test("triggers that land mid-sync queue exactly one more run", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    const pulls = server.pulls();

    const release = server.hold();
    const first = p.client.syncNow();
    await settle();
    const spend = p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    p.env.setVisible(true);
    const third = p.client.syncNow();
    const fourth = p.client.syncNow();
    await spend;
    release();
    await Promise.all([first, third, fourth]);
    await p.idle();
    expect(server.pulls()).toBe(pulls + 2);
    // The spend logged mid-sync was sent by the run after it.
    expect(p.state().outbox).toEqual([]);
  });
});

describe("an accepted entry stays", () => {
  test.each([
    { what: "a spend", undo: false, balance: 3760 },
    { what: "a spend and its undo", undo: true, balance: 5000 },
  ])("$what: accepted, then the refresh fails; it still counts, waits for nothing, and survives a relaunch", async ({ undo, balance }) => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    if (undo) await p.client.logEntry({ cardId: myer.id, kind: "void", amountCents: 0, refEntryId: spend.id });

    const pull = server.transport.getSnapshot;
    server.transport.getSnapshot = () => Promise.reject(new TransportError("network"));
    await goOnline(p);
    const logged = undo ? 2 : 1;
    expect(server.entries).toHaveLength(1 + logged);
    expect(p.state()).toMatchObject({ outbox: [], error: "unreachable" });
    expect(p.balance(myer.id)).toBe(balance);
    expect(p.view().entriesFor(myer.id)).toHaveLength(1 + logged);
    expect(p.view().entriesFor(myer.id)[0]).toMatchObject({ pending: false });

    p.client.stopSync();
    const relaunched = phone(server);
    await relaunched.client.store.load();
    expect(relaunched.state().outbox).toEqual([]);
    expect(relaunched.balance(myer.id)).toBe(balance);

    server.transport.getSnapshot = pull;
    await relaunched.start(ANN.id);
    expect(relaunched.view().entriesFor(myer.id)).toHaveLength(1 + logged);
    expect(relaunched.balance(myer.id)).toBe(balance);
  });

  test("another tab's older pull doesn't overwrite it on the phone", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const a = phone(server);
    const b = phone(server);
    await a.start(ANN.id);
    await b.start(ANN.id);

    // B's pull is answered before A's spend, but arrives after it.
    const pull = server.transport.getSnapshot;
    const old = await pull();
    let answer = (_: Snapshot) => {};
    server.transport.getSnapshot = () => new Promise((resolve) => (answer = resolve));
    const slow = b.client.syncNow();
    await settle();
    server.transport.getSnapshot = () => Promise.reject(new TransportError("network"));
    await a.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    await a.idle();
    expect(a.state().outbox).toEqual([]);
    answer(old);
    await slow;

    const relaunched = phone(server);
    await relaunched.client.store.load();
    expect(relaunched.balance(myer.id)).toBe(3760);
  });

  test("a pull that was out when another tab signed out doesn't write the copy back", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const a = phone(server);
    const b = phone(server);
    await a.start(ANN.id);
    await b.start(ANN.id);
    const release = server.hold();
    const running = b.client.syncNow();
    await settle();
    await a.client.wipeLocal();
    release();
    await running;
    expect((await everyRecord()).records).toEqual([]);
  });

  test("a spend accepted after another tab signed someone else in stays out of their copy", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const a = phone(server);
    await a.start(ANN.id);
    const release = server.hold();
    const spend = await a.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    await settle();
    // Bob takes over the phone's copy through another tab, straight into storage.
    const db = await openDB(DB_NAME);
    const stored = await db.get("snapshot", "current");
    await db.put("snapshot", { ...stored, me: BOB }, "current");
    await db.put("meta", { userId: BOB.id }, "meta");
    db.close();
    server.transport.getSnapshot = () => Promise.reject(new TransportError("network"));
    release();
    await a.idle();
    expect(server.entries.map((e) => e.id)).toContain(spend.id);
    const text = JSON.stringify((await everyRecord()).records);
    expect(text).toContain(BOB.id);
    expect(text).not.toContain(spend.id);
  });
});

describe("clocks", () => {
  test("on a phone whose clock is behind the card's last check, everything logged still counts", async () => {
    const myer = card("Myer");
    const start = { ...check(myer.id, 5000), occurredAt: "2026-10-24T10:00:00.000Z" };
    const server = fakeServer({ cards: [myer], entries: [start] });
    const p = phone(server, { now: () => new Date("2026-10-24T09:55:00.000Z") });
    await p.start(ANN.id);
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    expect(p.balance(myer.id)).toBe(3760);
    await p.client.logEntry({ cardId: myer.id, kind: "topup", amountCents: 1000 });
    expect(p.balance(myer.id)).toBe(4760);
    await p.client.logEntry({ cardId: myer.id, kind: "check", amountCents: 2000 });
    expect(p.balance(myer.id)).toBe(2000);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 500 });
    expect(p.balance(myer.id)).toBe(1500);
    await p.idle();
    expect(server.entries).toHaveLength(5);
    expect(p.balance(myer.id)).toBe(1500);
    expect(spend.occurredAt).toBe("2026-10-24T10:00:00.001Z");
  });

  test("a clock that is ahead of the card's entries is used as it is, and other cards don't matter", async () => {
    const [myer, coles] = [card("Myer"), card("Coles")];
    const later = { ...check(coles.id, 5000), occurredAt: "2027-01-01T00:00:00.000Z" };
    const server = fakeServer({ cards: [myer, coles], entries: [check(myer.id, 5000), later] });
    const p = phone(server, { now: () => new Date("2026-10-24T09:55:00.000Z") });
    await p.start(ANN.id);
    expect(await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 })).toMatchObject({ occurredAt: "2026-10-24T09:55:00.000Z" });
  });

  test("an offline spend sent after another phone's later check stays before it", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server, { now: () => new Date("2026-10-24T10:00:00.000Z") });
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    server.entries.push({ ...check(myer.id, 3760, BOB), occurredAt: "2026-10-24T11:00:00.000Z" });
    await goOnline(p);
    expect(p.state().outbox).toEqual([]);
    expect(p.balance(myer.id)).toBe(3760);
  });
});

describe("storage that doesn't work", () => {
  test("a refused write keeps the spend, says it isn't saved, and sends it once", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    refuseStorageWrites();
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    expect(spend.saved).toBe(false);
    expect(p.balance(myer.id)).toBe(3760);
    expect(p.state()).toMatchObject({ outbox: [{ id: spend.id }], unsaved: [spend.id] });

    await goOnline(p);
    await p.client.syncNow();
    expect(server.posted).toHaveLength(1);
    expect(server.entries.filter((e) => e.kind === "spend")).toHaveLength(1);
    expect(p.state()).toMatchObject({ outbox: [], unsaved: [], error: undefined });
    expect(p.balance(myer.id)).toBe(3760);
  });

  test("a spend that was stored isn't lost when storage then refuses to record that it was sent", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    expect((await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 })).saved).toBe(true);
    const refusing = refuseStorageWrites();
    await goOnline(p);
    expect(p.state()).toMatchObject({ outbox: [], error: undefined });
    refusing.mockRestore();
    p.client.stopSync();

    // The relaunch finds it still queued, and the server recognises the repeat.
    const relaunched = phone(server);
    await relaunched.client.store.load();
    expect(relaunched.balance(myer.id)).toBe(3760);
    await relaunched.start(ANN.id);
    expect(server.entries).toHaveLength(2);
    expect(relaunched.state().outbox).toEqual([]);
    expect(relaunched.balance(myer.id)).toBe(3760);
  });

  test("storage that won't open: the spend waits in memory, marked unsaved, and is sent once when the server returns", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server, { storageOpens: false });
    await p.start(ANN.id);
    expect(p.state().error).toBeUndefined();
    server.fail("network");
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 });
    await p.idle();
    expect(spend.saved).toBe(false);
    expect(p.state()).toMatchObject({ unsaved: [spend.id], error: "unreachable" });

    server.fail("ok");
    p.env.setVisible(true);
    await p.idle();
    expect(server.entries.filter((e) => e.kind === "spend")).toHaveLength(1);
    expect(p.state()).toMatchObject({ outbox: [], unsaved: [], error: undefined });
    expect(p.balance(myer.id)).toBe(3760);
  });
});

describe("the local store", () => {
  test("a copy stored before departures existed still opens, and a new one keeps them", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    // The fake answers as a server from before them.
    const before = phone(server);
    await before.start(ANN.id);
    expect((await everyRecord()).records).not.toContainEqual(expect.objectContaining({ departures: expect.anything() }));
    before.client.stopSync();

    const after = phone(server);
    await after.client.store.load();
    expect(after.balance(myer.id)).toBe(5000);
    expect(after.view().departures).toEqual([]);

    const line = { id: "1", action: "delete_card" as const, name: "Coles", userId: BOB.id, userName: "Bob", at: "2026-10-02T00:00:00.000Z" };
    const pull = server.transport.getSnapshot;
    server.transport.getSnapshot = async () => ({ ...(await pull()), departures: [{ ...line, cardId: "not for the phone" } as typeof line] });
    await after.start(ANN.id);
    // Read back offline, as the next launch does.
    const relaunched = phone(server);
    await relaunched.client.store.load();
    expect(relaunched.view().departures).toEqual([line]);
  });

  test("a wipe that storage refused doesn't leave the old person's queue for the next one to send", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    const spend = await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 1000 });
    const refusing = refuseStorageWrites();
    await expect(p.client.wipeLocal()).rejects.toThrow();
    refusing.mockRestore();

    online = true;
    server.as(BOB);
    await p.start(BOB.id);
    expect(JSON.stringify((await everyRecord()).records)).not.toContain(spend.id);
    expect(server.posted).toEqual([]);
  });

  test("no PIN is ever written, even one the server sends by mistake", async () => {
    const myer = card("Myer", { hasPin: true });
    const leaky = { ...myer, pin: "PIN-4321", pinEnc: "v1:secret" } as typeof myer;
    const server = fakeServer({ cards: [leaky], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });

    const { stores, records } = await everyRecord();
    expect(stores.sort()).toEqual([...STORE_NAMES].sort());
    expect(records.length).toBeGreaterThan(0);
    const text = JSON.stringify(records);
    // Not bare digits: a random UUID in the records can hold those.
    expect(text).not.toContain("PIN-4321");
    expect(text).not.toContain("v1:secret");
    expect(text).not.toMatch(/"pin/i);
    // The number is kept: the barcode must work with no signal.
    expect(text).toContain(myer.number);
    expect(p.view().cards[0]).not.toHaveProperty("pin");
  });

  test("asks for persistent storage once", async () => {
    const requestPersistence = vi.fn();
    const server = fakeServer({ cards: [] });
    const client = createLocalClient({ transport: server.transport, isOnline: () => true, storeOptions: { requestPersistence } });
    await Promise.all([client.store.load(), client.store.load()]);
    await client.store.load();
    expect(requestPersistence).toHaveBeenCalledTimes(1);
  });

  test("wipeLocal empties every object store and the view, and stops syncing", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    goOffline(p);
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 100 });
    expect((await everyRecord()).records.length).toBeGreaterThan(0);

    await p.client.wipeLocal();
    expect((await everyRecord()).records).toEqual([]);
    expect(p.state()).toMatchObject({ snapshot: undefined, outbox: [], userId: undefined, lastSyncedAt: undefined });
    expect(p.view().cards).toEqual([]);

    // Stopped: coming online doesn't pull the copy back.
    const pulls = server.pulls();
    await goOnline(p);
    expect(server.pulls()).toBe(pulls);
  });

  test("a sync that was out when the wipe happened doesn't write the copy back", async () => {
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);
    const release = server.hold();
    const running = p.client.syncNow();
    await settle();
    await p.client.wipeLocal();
    release();
    await running;
    await settle();
    expect(p.state().snapshot).toBeUndefined();
    expect((await everyRecord()).records).toEqual([]);
  });
});

describe("lie-fi", () => {
  test("a call that is never answered gives up after 15 s: aborted, 'Can't reach Tally' in the danger colour, and a retry is set", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    const myer = card("Myer");
    const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
    const p = phone(server);
    await p.start(ANN.id);

    // From now on the server accepts the connection and never answers.
    const signals: AbortSignal[] = [];
    const hanging = (signal?: AbortSignal) => {
      if (signal) signals.push(signal);
      return new Promise<never>(() => {});
    };
    server.transport.postEntries = (_entries, signal) => hanging(signal);
    server.transport.getSnapshot = (signal) => hanging(signal);

    // Saving starts a sync by itself.
    await p.client.logEntry({ cardId: myer.id, kind: "spend", amountCents: 500 });
    await settle();
    expect(p.state().syncing).toBe(true);
    expect(syncLineCopy({ online: true, pending: 1, lastSyncedAt: p.state().lastSyncedAt, error: p.state().error }, new Date()).text).toBe("Sending 1 change…");

    vi.advanceTimersByTime(SYNC_TIMEOUT_MS);
    await p.idle();
    expect(p.state()).toMatchObject({ syncing: false, error: "unreachable" });
    expect(p.state().outbox).toHaveLength(1);
    expect(signals.at(-1)?.aborted).toBe(true);
    expect(syncLineCopy({ online: true, pending: 1, lastSyncedAt: p.state().lastSyncedAt, error: p.state().error }, new Date())).toEqual({
      text: "Can't reach Tally · 1 waiting to send",
      tone: "danger",
    });
    expect(p.client.engine.failures()).toBe(1);
  });
});
