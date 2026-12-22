// An entry belongs to the person who logged it (docs/spec.md §6): only they
// are shown it, it is only ever sent as theirs, and only their sign-out
// deletes it. Several people and several tabs on one phone, over
// fake-indexeddb and a fake server.
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createLocalClient, EntryRefusedError, type LocalClient } from "../../src/client/localClient";
import { DB_NAME, type MetaRecord, type OutboxRecord } from "../../src/client/store/db";
import { snapshotView } from "../../src/client/store/view";
import type { Rejection } from "../../src/client/sync/engine";
import { TransportError } from "../../src/client/sync/port";
import type { Snapshot } from "../../src/domain/sync";
import { ANN, BOB, card, check, fakeEnvironment, fakeServer, freshIndexedDb, type Person, refuseStorageWrites, settle } from "./fakes";

let online = true;
const clients: LocalClient[] = [];

type Server = ReturnType<typeof fakeServer>;
type Tab = ReturnType<typeof openTab>;

/** One tab on the phone. Every tab shares the same IndexedDB. */
function openTab(server: Server, now?: () => Date) {
  const client = createLocalClient({ transport: server.transport, isOnline: () => online, now, storeOptions: { requestPersistence: () => {} } });
  clients.push(client);
  const env = fakeEnvironment();
  const rejected: Rejection[] = [];
  client.onRejected((rejections) => rejected.push(...rejections));
  const idle = async () => {
    for (let i = 0; i < 400; i++) {
      await settle();
      if (!client.store.getState().syncing) return;
    }
    throw new Error("sync never finished");
  };
  return {
    client,
    env,
    rejected,
    idle,
    state: () => client.store.getState(),
    balance: (cardId: string) => snapshotView(client.store.getState(), "2026-10-24").cards.find((c) => c.id === cardId)?.balanceCents,
    async start(person: Person) {
      client.startSync(env.env, person.id);
      await idle();
    },
    /** The person looks at this tab again, which syncs. */
    async look() {
      env.setVisible(true);
      await idle();
    },
  };
}

/** What IndexedDB holds. */
async function stored(): Promise<{ outbox: OutboxRecord[]; meta?: MetaRecord; snapshot?: Snapshot }> {
  const db = await openDB(DB_NAME);
  const found = { outbox: await db.getAll("outbox"), meta: await db.get("meta", "meta"), snapshot: await db.get("snapshot", "current") };
  db.close();
  return found;
}

function household() {
  const myer = card("Myer");
  const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
  const spend = (tab: Tab, amountCents = 1000) => tab.client.logEntry({ cardId: myer.id, kind: "spend", amountCents });
  const authors = () => server.entries.filter((e) => e.kind === "spend").map((e) => e.createdByName);
  return { myer, server, spend, authors };
}

function goOffline(...tabs: Tab[]) {
  online = false;
  for (const tab of tabs) tab.env.goOffline();
}

beforeEach(() => {
  online = true;
  freshIndexedDb();
});

afterEach(() => {
  for (const client of clients.splice(0)) client.stopSync();
  vi.restoreAllMocks();
});

describe("sending", () => {
  test.each([
    ["is in the wallet too", false],
    ["isn't in that wallet", true],
  ])("a spend queued in Ann's tab is never sent as Bob's, when Bob signs in elsewhere and %s", async (_, outsider) => {
    const { myer, server, spend, authors } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    goOffline(tab);
    const logged = await spend(tab);

    // Bob's session, through another tab. Nobody has told this one.
    online = true;
    server.as(BOB);
    if (outsider) server.deleteCard(myer.id);
    await tab.look();
    expect(authors()).toEqual([]);
    expect(tab.rejected).toEqual([]);
    expect(tab.state()).toMatchObject({ userId: BOB.id, outbox: [], error: undefined });
    expect((await stored()).outbox).toMatchObject([{ id: logged.id, createdBy: ANN.id }]);
  });

  test("it waits on the phone, out of Bob's sight, and is sent as Ann's when she signs in again", async () => {
    const { myer, server, spend, authors } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    goOffline(tab);
    await spend(tab);
    online = true;
    server.as(BOB);
    await tab.start(BOB);
    expect(tab.balance(myer.id)).toBe(5000);
    expect(tab.state().leftBehind).toEqual({ name: "Ann", count: 1, saved: true });
    await spend(tab, 200);
    await tab.idle();
    tab.client.stopSync();

    // Bob's next launch doesn't pick it up either.
    const bobs = openTab(server);
    await bobs.start(BOB);
    expect(bobs.state().outbox).toEqual([]);
    expect(authors()).toEqual(["Bob"]);
    bobs.client.stopSync();

    server.as(ANN);
    const anns = openTab(server);
    await anns.start(ANN);
    expect(authors()).toEqual(["Bob", "Ann"]);
    expect(anns.balance(myer.id)).toBe(3800);
    expect((await stored()).outbox).toEqual([]);
  });

  test("a spend logged offline in a tab that then closed is sent, once, by the tab left open", async () => {
    const { myer, server, spend, authors } = household();
    const [open, closed] = [openTab(server), openTab(server)];
    await open.start(ANN);
    await closed.start(ANN);
    goOffline(open, closed);
    await spend(closed);
    closed.client.stopSync();

    online = true;
    await open.look();
    expect(authors()).toEqual(["Ann"]);
    expect(open.balance(myer.id)).toBe(4000);
    expect(open.state()).toMatchObject({ outbox: [], unsaved: [], error: undefined });
    expect((await stored()).outbox).toEqual([]);
    await open.look();
    expect(authors()).toEqual(["Ann"]);
  });

  test("a refused spend storage won't let go of is reported once, not at every sync", async () => {
    const { myer, server, spend, authors } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    goOffline(tab);
    const logged = await spend(tab);
    server.deleteCard(myer.id);
    online = true;
    const refusing = refuseStorageWrites();
    await tab.look();
    await tab.look();
    refusing.mockRestore();
    await tab.look();
    expect((await stored()).outbox).toMatchObject([{ id: logged.id }]);
    expect(tab.rejected.map(({ entry }) => entry.id)).toEqual([logged.id]);
    expect(authors()).toEqual([]);
  });

  test("a spend and a copy stored before this rule existed are still sent, once, as their author's", async () => {
    const { myer, server, authors } = household();
    const old = openTab(server);
    await old.start(ANN);
    old.client.stopSync();
    const db = await openDB(DB_NAME);
    await db.put("meta", { userId: ANN.id, lastSyncedAt: "2026-10-01T00:00:00.000Z" }, "meta");
    await db.add("outbox", { ...check(myer.id, 1000), kind: "spend", occurredAt: "2026-10-02T00:00:00.000Z" });
    db.close();

    const tab = openTab(server);
    await tab.client.store.load();
    expect(tab.balance(myer.id)).toBe(4000);
    await tab.start(ANN);
    await tab.client.syncNow();
    expect(authors()).toEqual(["Ann"]);
    expect(tab.state().outbox).toEqual([]);
    expect((await stored()).meta?.revision).toBeDefined();
  });
});

describe("storing", () => {
  test("a tab whose copy another tab signed out refuses to log, rather than say it's saved", async () => {
    const { server, spend, authors } = household();
    const stale = openTab(server);
    const other = openTab(server);
    await stale.start(ANN);
    await other.start(ANN);
    goOffline(stale, other);
    await other.client.wipeLocal();

    await expect(spend(stale)).rejects.toMatchObject({ reason: "signed_out" });
    expect(stale.state().outbox).toEqual([]);
    expect((await stored()).outbox).toEqual([]);

    // Bob's first sync and his next launch find nothing of hers.
    stale.client.stopSync();
    online = true;
    server.as(BOB);
    await other.start(BOB);
    other.client.stopSync();
    await openTab(server).start(BOB);
    expect(authors()).toEqual([]);
  });

  test("a tab whose copy another tab signed out lets go of the cards when its session ends", async () => {
    const { server } = household();
    const stale = openTab(server);
    const other = openTab(server);
    await stale.start(ANN);
    await other.start(ANN);
    // The session only expired: the copy stays, read-only.
    await stale.client.sessionEnded();
    expect(stale.state()).toMatchObject({ error: "signed-out", userId: ANN.id });
    expect(stale.state().snapshot).toBeDefined();

    await other.client.wipeLocal();
    await stale.client.sessionEnded();
    expect(stale.state().snapshot).toBeUndefined();
    expect(stale.state().userId).toBeUndefined();
  });

  test("after storage refused both the wipe and Bob's first save, what he logs next really is saved", async () => {
    const { server, spend, authors } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    const refusing = refuseStorageWrites();
    await expect(tab.client.wipeLocal()).rejects.toThrow();
    server.as(BOB);
    await tab.start(BOB);
    refusing.mockRestore();
    goOffline(tab);
    expect((await spend(tab)).saved).toBe(true);
    // Ann signed out: storage that works again holds Bob's copy, not hers.
    expect(await stored()).toMatchObject({ meta: { userId: BOB.id }, snapshot: { me: { id: BOB.id } } });
    tab.client.stopSync();

    const relaunched = openTab(server);
    await relaunched.client.store.load();
    expect(relaunched.state()).toMatchObject({ userId: BOB.id, outbox: [{ createdBy: BOB.id }] });
    online = true;
    await relaunched.start(BOB);
    expect(authors()).toEqual(["Bob"]);
  });

  test("a copy stored without a revision isn't written back by a pull that was out when another tab signed out", async () => {
    const { server } = household();
    const a = openTab(server);
    const b = openTab(server);
    await a.start(ANN);
    await b.start(ANN);
    const db = await openDB(DB_NAME);
    await db.put("meta", { userId: ANN.id, lastSyncedAt: "2026-10-01T00:00:00.000Z" }, "meta");
    db.close();
    const release = server.hold();
    const running = b.client.syncNow();
    await settle();
    await a.client.wipeLocal();
    release();
    await running;
    expect(await stored()).toEqual({ outbox: [], meta: undefined, snapshot: undefined });
  });

  test("two entries logged in the same moment keep their order", async () => {
    const { server, spend } = household();
    const tab = openTab(server, () => new Date("2026-10-24T00:00:00.000Z"));
    await tab.start(ANN);
    goOffline(tab);
    const [first, second] = await Promise.all([spend(tab), spend(tab)]);
    expect([first.occurredAt, second.occurredAt]).toEqual(["2026-10-24T00:00:00.000Z", "2026-10-24T00:00:00.001Z"]);
  });
});

describe("clearing", () => {
  test("Ann's old tab turning into Bob's leaves his unsent spend, and shows it", async () => {
    const { myer, server, spend, authors } = household();
    const old = openTab(server);
    const bobs = openTab(server);
    await old.start(ANN);
    await bobs.start(ANN);
    await bobs.client.wipeLocal();
    server.as(BOB);
    await bobs.start(BOB);
    goOffline(bobs);
    const logged = await spend(bobs);

    online = true;
    server.fail("network");
    await old.start(BOB);
    expect((await stored()).outbox).toMatchObject([{ id: logged.id }]);
    expect(old.state()).toMatchObject({ userId: BOB.id, outbox: [{ id: logged.id }] });
    expect(old.balance(myer.id)).toBe(4000);
    server.fail("ok");
    await old.look();
    expect(authors()).toEqual(["Bob"]);
  });

  test("Ann's old tab still syncing as Ann doesn't clear Bob's copy or his queue", async () => {
    const { server, spend } = household();
    const old = openTab(server);
    const bobs = openTab(server);
    await old.start(ANN);
    await bobs.start(ANN);
    await bobs.client.wipeLocal();
    server.as(BOB);
    await bobs.start(BOB);
    goOffline(bobs);
    const logged = await spend(bobs);
    online = true;
    server.fail("network");
    await old.look();
    expect(await stored()).toMatchObject({ meta: { userId: BOB.id }, outbox: [{ id: logged.id }] });
  });

  test("a spend only the open tab holds outlives someone else's turn, and says to keep Tally open", async () => {
    const { server, spend, authors } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    goOffline(tab);
    const refusing = refuseStorageWrites();
    const logged = await spend(tab);
    expect(logged.saved).toBe(false);
    refusing.mockRestore();

    online = true;
    server.as(BOB);
    await tab.start(BOB);
    expect(authors()).toEqual([]);
    expect(tab.state()).toMatchObject({ outbox: [], stranded: [{ id: logged.id }], leftBehind: { name: "Ann", count: 1, saved: false } });
    expect(tab.client.store.holdsUnstored()).toBe(true);

    server.as(ANN);
    await tab.start(ANN);
    expect(authors()).toEqual(["Ann"]);
    expect(tab.state().stranded).toEqual([]);
    expect(tab.client.store.holdsUnstored()).toBe(false);
  });

  test("signing out counts what other tabs queued, deletes it, and leaves another person's waiting spend", async () => {
    const { server, spend, authors } = household();
    const first = openTab(server);
    await first.start(ANN);
    goOffline(first);
    const anns = await spend(first);
    online = true;
    server.as(BOB);
    await first.start(BOB);
    const second = openTab(server);
    await second.start(BOB);
    goOffline(first, second);
    await spend(first);
    expect(second.state().outbox).toEqual([]);
    expect(await second.client.store.unsentCount()).toBe(1);

    await second.client.wipeLocal();
    expect(await stored()).toMatchObject({ outbox: [{ id: anns.id }], meta: undefined, snapshot: undefined });
    online = true;
    server.as(ANN);
    await openTab(server).start(ANN);
    expect(authors()).toEqual(["Ann"]);
  });

  test("signing out while a spend is being stored doesn't claim it was saved", async () => {
    const { server, spend } = household();
    const tab = openTab(server);
    await tab.start(ANN);
    goOffline(tab);
    const logging = spend(tab).then(
      () => "logged",
      (error: unknown) => (error instanceof EntryRefusedError ? error.reason : "failed")
    );
    await tab.client.wipeLocal();
    expect(await logging).toBe("signed_out");
    expect((await stored()).outbox).toEqual([]);
  });
});

test("whatever two people do in two tabs over bad signal, every spend lands once, as the person who logged it", async () => {
  for (let seed = 1; seed <= 40; seed++) {
    freshIndexedDb();
    online = true;
    let z = seed * 7919;
    const random = () => {
      z = (z * 1103515245 + 12345) % 2147483648;
      return z / 2147483648;
    };
    const { server, spend } = household();
    const { postEntries, getSnapshot } = server.transport;
    const flaky =
      <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
      async (...args: A): Promise<R> => {
        await settle(Math.floor(random() * 5));
        if (random() < 0.2) throw new TransportError("network");
        const answer = structuredClone(await call(...args));
        await settle(Math.floor(random() * 5));
        if (random() < 0.2) throw new TransportError("network");
        return answer;
      };
    server.transport.postEntries = flaky(postEntries);
    server.transport.getSnapshot = flaky(getSnapshot);

    let session = ANN;
    const tabs = [openTab(server), openTab(server)];
    for (const tab of tabs) await tab.start(ANN);
    const logged = new Map<string, string>();
    for (let i = 0; i < 25; i++) {
      const at = Math.floor(random() * 2);
      const tab = tabs[at]!;
      const dice = random();
      if (dice < 0.45) {
        const entry = await spend(tab, 1 + Math.floor(random() * 50)).catch((error: unknown) => {
          if (error instanceof EntryRefusedError) return undefined;
          throw error;
        });
        if (entry) logged.set(entry.id, entry.createdBy);
      } else if (dice < 0.6) {
        // The session passes to the other person, and only this tab hears of it.
        session = session === ANN ? BOB : ANN;
        server.as(session);
        tab.client.startSync(tab.env.env, session.id);
      } else if (dice < 0.75) void tab.client.syncNow();
      else if (dice < 0.85) {
        tab.client.stopSync();
        await tab.idle();
        tabs[at] = openTab(server);
        tabs[at]!.client.startSync(tabs[at]!.env.env, session.id);
      } else await settle(3);
    }
    for (const tab of tabs) {
      await tab.idle();
      tab.client.stopSync();
    }
    Object.assign(server.transport, { postEntries, getSnapshot });
    for (const person of [ANN, BOB]) {
      server.as(person);
      const tab = openTab(server);
      await tab.start(person);
      tab.client.stopSync();
    }
    const landed = server.entries.filter((e) => e.kind === "spend").map((e) => [e.id, e.createdBy]);
    expect(landed.sort(), `seed ${seed}`).toEqual([...logged].sort());
    expect((await stored()).outbox, `seed ${seed}`).toEqual([]);
  }
}, 60_000);
