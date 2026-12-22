// The local copy as the app sees it: an in-memory mirror of IndexedDB that
// pages subscribe to (useSyncExternalStore), loaded once at start and written
// through on every change. The mirror updates first, so a spend shows at once;
// each method resolves once IndexedDB has it too, or has refused it. Storage
// that fails (full, blocked, closed by the browser) never stops the mirror or
// sync: only `addPending` reports it, because only an entry the server doesn't
// have yet can be lost.
//
// Tabs share IndexedDB but each has its own mirror, so a write reads what it
// needs from the database inside its transaction rather than trusting the mirror.
//
// Whose is it? One rule for entries: an entry belongs to the person who logged
// it (`createdBy`). `state.outbox` holds only the current person's, and only
// their own sign-out, or the server's answer, deletes it. Another person
// signing in leaves it queued for its owner's return.
//
// The cards are different: the stored snapshot is one person's at a time, named
// by the meta record, and can always be fetched again. So the next person's
// replaces it, and anyone's sign-out deletes it.
import type { IDBPTransaction } from "idb";
import type { EntryView, Snapshot } from "../../domain/sync";
import { lastSignOut } from "../signOutMark";
import { type Db, META_KEY, type MetaRecord, type OutboxRecord, openTallyDb, SNAPSHOT_KEY, STORE_NAMES, type TallyDB } from "./db";
import { entryView, sanitiseSnapshot } from "./sanitise";

export type SyncError = "offline" | "unreachable" | "signed-out";

export type LocalState = {
  /** `loading` until IndexedDB has been read once. */
  status: "loading" | "ready";
  /** Who is using this tab's copy. Undefined until someone is known to be. */
  userId?: string;
  snapshot?: Snapshot;
  /** `userId`'s entries, logged here and not yet accepted by the server, oldest first. */
  outbox: readonly EntryView[];
  /** The ids in the outbox that IndexedDB refused: held in memory only, so closing the app loses them. */
  unsaved: readonly string[];
  /** Other people's entries that IndexedDB refused. Only this tab has them, until their owner signs in here again. */
  stranded: readonly EntryView[];
  /** Set when the copy passes from one person to another (or to nobody) with the first one's entries still unsent. */
  leftBehind?: LeftBehind;
  /** When the last full sync finished. */
  lastSyncedAt?: string;
  /** What the browser says about the network. */
  online: boolean;
  /** A sync is running. */
  syncing: boolean;
  /** Why the last sync failed; cleared by the next one that works. */
  error?: SyncError;
};

/** Whose entries were left waiting, how many, and whether the phone has stored them all. */
export type LeftBehind = { name: string; count: number; saved: boolean };

/**
 * What became of an entry handed to `addPending`:
 * - `saved`: stored on the phone, or already with the server.
 * - `unsaved`: the phone couldn't store it. It counts and will be sent, so never add it again.
 * - `refused`: nothing was kept, because the person who logged it is no longer signed in on this phone.
 */
export type AddOutcome = "saved" | "unsaved" | "refused";

export type SyncStatusPatch = Partial<Pick<LocalState, "online" | "syncing" | "error">>;

export type LocalStore = {
  getState: () => LocalState;
  subscribe: (listener: () => void) => () => void;
  /** Read IndexedDB into the mirror. Idempotent; every other method waits for it. */
  load: () => Promise<void>;
  /** Changes with every change of person in this tab and every sign-out in any tab, so a sync that started before one can tell. */
  generation: () => string;
  /** Queue an entry as its author's. The mirror has it by the time this returns its promise. */
  addPending: (entry: EntryView) => Promise<AddOutcome>;
  /**
   * The server answered for these: they leave the outbox, and the accepted ones
   * join the snapshot in the same transaction, so they keep counting even if
   * the refresh that would bring them back never arrives.
   */
  settlePending: (accepted: readonly string[], rejected: readonly string[]) => Promise<void>;
  /**
   * Make this tab `userId`'s: their queue, and their cards if the phone has
   * them. Someone else's cards go; their queue stays, unseen. Already theirs,
   * it takes up what they queued in other tabs, which may have closed since.
   */
  claimUser: (userId: string) => Promise<void>;
  /** Empty the mirror if another tab has signed this person out, or someone else in. */
  dropIfTaken: () => Promise<void>;
  /** How many of this person's entries signing out would delete, other tabs' stored ones included. */
  unsentCount: () => Promise<number>;
  /** Whether closing or reloading this tab now could lose an entry. Subscribers hear when it changes. */
  holdsUnstored: () => boolean;
  /** Which version of the snapshot IndexedDB holds. Read it before a pull and hand it to `saveSnapshot`. */
  revision: () => Promise<string | undefined>;
  /**
   * Make a pulled snapshot current, unless anyone signed out, here or in
   * another tab, since `generation` was read. If another tab changed the stored copy since
   * `revision` was read, this pull may be the older one, so only this tab's
   * mirror takes it.
   */
  saveSnapshot: (snapshot: Snapshot, syncedAt: string, generation: string, revision: string | undefined) => Promise<void>;
  /** Sync status lives in memory only. */
  setSync: (patch: SyncStatusPatch) => void;
  /** Sign-out: delete the cards and this person's queue, from storage and the mirror. */
  wipe: () => Promise<void>;
};

export type LocalStoreOptions = {
  /** Opens the database. Tests pass one over fake-indexeddb. */
  open?: () => Promise<Db>;
  /** Asks the browser to keep the data under storage pressure. Called once, on load. */
  requestPersistence?: () => void;
};

/** `navigator.storage.persist()`, where it exists. Never throws. */
export function requestPersistentStorage(): void {
  try {
    if (typeof navigator === "undefined") return;
    void navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Not offered here; the copy is just evictable.
  }
}

function withoutSeq(record: OutboxRecord): EntryView {
  return entryView(record);
}

type Contents = { snapshot?: Snapshot; rows: OutboxRecord[]; meta?: MetaRecord };

/** Names one version of the stored copy. Copies stored before `revision` existed are told apart by owner and time. Pure. */
function versionOf(meta: MetaRecord | undefined): string | undefined {
  return meta && (meta.revision ?? `${meta.userId} ${meta.lastSyncedAt ?? ""}`);
}

/** `snapshot` plus the entries it doesn't have yet. Pure. */
function withEntries(snapshot: Snapshot, entries: readonly EntryView[]): Snapshot {
  const known = new Set(snapshot.entries.map((entry) => entry.id));
  return { ...snapshot, entries: [...snapshot.entries, ...entries.filter((entry) => !known.has(entry.id))] };
}

export function createLocalStore({ open = () => openTallyDb(), requestPersistence = requestPersistentStorage }: LocalStoreOptions = {}): LocalStore {
  let state: LocalState = { status: "loading", outbox: [], unsaved: [], stranded: [], online: true, syncing: false };
  const listeners = new Set<() => void>();
  let gen = 0;
  let wipes = 0;
  let storing = 0;
  // Whether storage has held this person's copy while this tab was theirs. If
  // so and it's gone, another tab signed them out. If not, storage refused it.
  let inStorage = false;
  // Entries of a sign-out that storage refused: deleted with the next write it takes.
  const condemned = new Set<string>();
  // Entries the server has answered for. Storage may refuse to delete one, and it mustn't be queued again.
  const settled = new Set<string>();
  let loading: Promise<void> | undefined;
  // Undefined when IndexedDB couldn't be opened (a locked-down browser): the
  // app still works for this page's life, it just doesn't survive a reload.
  let db: Db | undefined;

  const set = (patch: Partial<LocalState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const read = async (open: Db): Promise<Contents> => {
    const tx = open.transaction(STORE_NAMES, "readonly");
    const [snapshot, rows, meta] = await Promise.all([
      tx.objectStore("snapshot").get(SNAPSHOT_KEY),
      tx.objectStore("outbox").getAll(),
      tx.objectStore("meta").get(META_KEY),
    ]);
    await tx.done;
    return { snapshot, rows, meta };
  };

  const generation = () => `${gen} ${lastSignOut()}`;

  /** What IndexedDB holds, or undefined when it can't be read. */
  const tryRead = async (): Promise<Contents | undefined> => {
    try {
      return db && (await read(db));
    } catch {
      return undefined;
    }
  };

  const load = () => {
    loading ??= (async () => {
      requestPersistence();
      try {
        db = await open();
        const { snapshot, rows, meta } = await read(db);
        inStorage = meta !== undefined;
        set({
          status: "ready",
          snapshot,
          outbox: rows.filter((row) => row.createdBy === meta?.userId).map(withoutSeq),
          userId: meta?.userId,
          lastSyncedAt: meta?.lastSyncedAt,
        });
      } catch {
        db = undefined;
        set({ status: "ready" });
      }
    })();
    return loading;
  };

  /** Run `write` against IndexedDB. Resolves to whether it was committed; never rejects. */
  const tryWrite = async (write: (db: Db) => Promise<unknown>): Promise<boolean> => {
    if (!db) return false;
    try {
      await write(db);
      return true;
    } catch {
      return false;
    }
  };

  /** Whether the stored copy is no longer this tab's person's, though it was. */
  const isTaken = (contents: Contents | undefined) => inStorage && contents !== undefined && contents.meta?.userId !== state.userId;

  /** Turn the mirror into `next`'s, from what storage and this tab's memory hold of theirs. Synchronous, so no entry can slip in between. */
  const enter = (next: string | undefined, contents: Contents | undefined) => {
    const previous = state.userId;
    // With storage unreadable, memory is all there is to go on.
    const inMemory = contents ? state.outbox.filter((entry) => state.unsaved.includes(entry.id)) : state.outbox;
    const rows = (contents?.rows ?? []).filter((row) => !condemned.has(row.id)).map(withoutSeq);
    const storedIds = new Set(rows.map((entry) => entry.id));
    const held = [...state.stranded, ...inMemory].filter((entry) => !storedIds.has(entry.id));
    const theirs = (entry: EntryView) => entry.createdBy === next;
    const stranded = held.filter((entry) => !theirs(entry));
    const left = previous === next ? [] : [...rows, ...stranded].filter((entry) => entry.createdBy === previous);
    const copy = next !== undefined && contents?.meta?.userId === next ? contents : undefined;
    gen += 1;
    inStorage = copy !== undefined;
    set({
      userId: next,
      snapshot: copy?.snapshot,
      lastSyncedAt: copy?.meta?.lastSyncedAt,
      outbox: [...rows, ...held].filter(theirs),
      unsaved: held.filter(theirs).map((entry) => entry.id),
      stranded,
      leftBehind: left[0] && { name: left[0].createdByName, count: left.length, saved: !left.some((entry) => stranded.includes(entry)) },
    });
  };

  type WriteTx = IDBPTransaction<TallyDB, typeof STORE_NAMES, "readwrite">;

  /** Delete the queued entries `gone` picks. */
  const deleteRows = async (tx: WriteTx, gone: (row: OutboxRecord) => boolean) => {
    const outbox = tx.objectStore("outbox");
    for (const row of await outbox.getAll()) if (row.seq !== undefined && gone(row)) await outbox.delete(row.seq);
  };

  /** Store `userId`'s copy in place of whatever is there, and finish any sign-out storage refused earlier. */
  const putCopy = async (tx: WriteTx, snapshot: Snapshot, userId: string, lastSyncedAt: string | undefined) => {
    await deleteRows(tx, (row) => condemned.has(row.id));
    await tx.objectStore("snapshot").put(snapshot, SNAPSHOT_KEY);
    await tx.objectStore("meta").put({ userId, lastSyncedAt, revision: crypto.randomUUID() }, META_KEY);
  };

  const wipe = async () => {
    await load();
    const { userId, outbox } = state;
    const ids = new Set(outbox.map((entry) => entry.id));
    const mine = (row: OutboxRecord) => row.createdBy === userId || ids.has(row.id) || condemned.has(row.id);
    gen += 1;
    wipes += 1;
    inStorage = false;
    set({ snapshot: undefined, outbox: [], unsaved: [], userId: undefined, lastSyncedAt: undefined, error: undefined, leftBehind: undefined });
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAMES, "readwrite");
      await Promise.all([deleteRows(tx, mine), tx.objectStore("snapshot").clear(), tx.objectStore("meta").clear(), tx.done]);
      condemned.clear();
    } catch (error) {
      const rows = (await tryRead())?.rows ?? [];
      for (const id of [...ids, ...rows.filter(mine).map((row) => row.id)]) condemned.add(id);
      throw error;
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load,
    generation,

    async addPending(entry) {
      if (state.status === "loading") await load();
      const stored = entryView(entry);
      const author = stored.createdBy;
      if (author !== state.userId) return "refused";
      const { snapshot, lastSyncedAt } = state;
      const wasInStorage = inStorage;
      const startedAt = gen;
      const wipesBefore = wipes;
      set({ outbox: [...state.outbox, stored] });
      storing += 1;
      let signedOut = false;
      let repaired = false;
      // Committed, not merely added: the caller tells the person it's saved,
      // and the phone may be locked or the app closed the moment after.
      const committed = await tryWrite((open) => {
        const tx = open.transaction(STORE_NAMES, "readwrite");
        const add = async () => {
          const meta = await tx.objectStore("meta").get(META_KEY);
          if (meta?.userId !== author) {
            if (wasInStorage) {
              signedOut = true;
              return;
            }
            // Storage refused this person's copy earlier. It must go in with the
            // entry: a relaunch would otherwise open the last person's cards.
            if (snapshot) {
              await putCopy(tx, snapshot, author, lastSyncedAt);
              repaired = true;
            }
          }
          await tx.objectStore("outbox").add(stored);
        };
        return Promise.all([add(), tx.done]);
      });
      storing -= 1;
      const waiting = state.outbox.some((e) => e.id === stored.id);
      let outcome: AddOutcome;
      if (wipes !== wipesBefore) outcome = "refused";
      // A sync may have sent it while storage was busy or failing; then there's nothing left to lose.
      else if (gen === startedAt && !waiting) outcome = "saved";
      else if (committed) outcome = signedOut ? "refused" : "saved";
      else outcome = "unsaved";

      if (outcome === "refused") set({ outbox: state.outbox.filter((e) => e.id !== stored.id) });
      else if (outcome === "saved") {
        if (repaired && state.userId === author) inStorage = true;
        set({});
      } else if (state.userId === author) {
        set({ outbox: waiting ? state.outbox : [...state.outbox, stored], unsaved: [...state.unsaved, stored.id] });
      } else set({ stranded: [...state.stranded, stored] });
      return outcome;
    },

    async settlePending(accepted, rejected) {
      await load();
      const gone = new Set([...accepted, ...rejected]);
      if (gone.size === 0) return;
      for (const id of gone) settled.add(id);
      const { userId, snapshot, outbox, unsaved } = state;
      const taken = new Set(accepted);
      const entries = outbox.filter((entry) => taken.has(entry.id));
      set({
        outbox: outbox.filter((entry) => !gone.has(entry.id)),
        unsaved: unsaved.filter((id) => !gone.has(id)),
        snapshot: snapshot && withEntries(snapshot, entries),
      });
      await tryWrite((open) => {
        const tx = open.transaction(STORE_NAMES, "readwrite");
        const settle = async () => {
          const byId = tx.objectStore("outbox").index("byId");
          for (const id of gone) {
            const key = await byId.getKey(id);
            if (key !== undefined) await tx.objectStore("outbox").delete(key);
          }
          const meta = await tx.objectStore("meta").get(META_KEY);
          const stored = await tx.objectStore("snapshot").get(SNAPSHOT_KEY);
          // Wiped, or someone else's by now (another tab): not ours to add to.
          if (!stored || !meta || meta.userId !== userId || entries.length === 0) return;
          await tx.objectStore("snapshot").put(withEntries(stored, entries), SNAPSHOT_KEY);
          await tx.objectStore("meta").put({ ...meta, revision: crypto.randomUUID() }, META_KEY);
        };
        return Promise.all([settle(), tx.done]);
      });
    },

    async claimUser(userId) {
      await load();
      const contents = await tryRead();
      if (state.userId === userId) {
        // Another tab signed this person out, or someone else in. The copy
        // there now isn't this tab's to clear: the server will say whose turn it is.
        if (isTaken(contents)) enter(userId, contents);
        else {
          const known = new Set([...state.outbox.map((entry) => entry.id), ...settled, ...condemned]);
          const others = (contents?.rows ?? []).filter((row) => row.createdBy === userId && !known.has(row.id));
          if (others.length > 0) set({ outbox: [...state.outbox, ...others.map(withoutSeq)] });
        }
        return;
      }
      enter(userId, contents);
      if (contents?.meta === undefined || contents.meta.userId === userId) return;
      await tryWrite((open) => {
        const tx = open.transaction(STORE_NAMES, "readwrite");
        const clear = async () => {
          const meta = await tx.objectStore("meta").get(META_KEY);
          if (meta === undefined || meta.userId === userId) return;
          await tx.objectStore("snapshot").clear();
          await tx.objectStore("meta").clear();
        };
        return Promise.all([clear(), tx.done]);
      });
    },

    async dropIfTaken() {
      await load();
      const contents = await tryRead();
      if (state.userId !== undefined && isTaken(contents)) enter(undefined, contents);
    },

    async unsentCount() {
      await load();
      const rows = (await tryRead())?.rows ?? [];
      return new Set([...state.outbox, ...rows.filter((row) => row.createdBy === state.userId)].map((entry) => entry.id)).size;
    },

    holdsUnstored: () => storing > 0 || state.unsaved.length > 0 || state.stranded.length > 0,

    async revision() {
      await load();
      try {
        return versionOf(await db?.get("meta", META_KEY));
      } catch {
        return undefined;
      }
    },

    async saveSnapshot(snapshot, syncedAt, expected, revision) {
      await load();
      const clean = sanitiseSnapshot(snapshot);
      const me = clean.me.id;
      const contents = state.userId === me ? undefined : await tryRead();
      if (generation() !== expected) return;
      const signOut = lastSignOut();
      if (state.userId !== me) enter(me, contents);
      set({ snapshot: clean, lastSyncedAt: syncedAt });
      let holder: string | undefined;
      const committed = await tryWrite((open) => {
        const tx = open.transaction(STORE_NAMES, "readwrite");
        const save = async () => {
          const meta = await tx.objectStore("meta").get(META_KEY);
          holder = meta?.userId;
          // A sign-out is noted before it deletes the copy. So if there's no new
          // one by now, its deletion is still to come, and takes this with it.
          if (lastSignOut() !== signOut || versionOf(meta) !== revision) return;
          await putCopy(tx, clean, me, syncedAt);
          holder = me;
        };
        return Promise.all([save(), tx.done]);
      });
      // No copy at all here means another tab wiped it while the pull was out.
      if (committed && state.userId === me) inStorage = holder === undefined || holder === me;
    },

    setSync(patch) {
      set(patch);
    },

    wipe,
  };
}
