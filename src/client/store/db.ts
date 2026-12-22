// The phone's copy in IndexedDB (docs/spec.md §6): the last snapshot, the
// outbox of entries the server hasn't accepted yet, and a meta record. Three
// object stores, nothing else. PINs are never written here: the snapshot
// carries none, and what is stored is rebuilt field by field (./sanitise.ts),
// so a PIN the server sent by mistake would still not land.
import { type DBSchema, type IDBPDatabase, openDB } from "idb";
import type { EntryView, Snapshot } from "../../domain/sync";

export const DB_NAME = "tally";
export const DB_VERSION = 1;

export const SNAPSHOT_KEY = "current";
export const META_KEY = "meta";

/**
 * Who the copy belongs to and when it was last current. `revision` is a new
 * random id each time the stored snapshot changes, so a pull can tell whether
 * another tab changed or wiped the copy while it was out.
 */
export type MetaRecord = { userId: string; lastSyncedAt?: string; revision?: string };

/**
 * One queued entry. `seq` is IndexedDB's auto-increment key, so reading the
 * store back gives the order entries were logged in: a void and the spend it
 * undoes are sent in that order even when their clocks tie.
 */
export type OutboxRecord = EntryView & { seq?: number };

export interface TallyDB extends DBSchema {
  snapshot: { key: string; value: Snapshot };
  outbox: { key: number; value: OutboxRecord; indexes: { byId: string } };
  meta: { key: string; value: MetaRecord };
}

export const STORE_NAMES = ["snapshot", "outbox", "meta"] as const;

export type Db = IDBPDatabase<TallyDB>;

/** Open (and on first use, create) the database. */
export function openTallyDb(name: string = DB_NAME): Promise<Db> {
  return openDB<TallyDB>(name, DB_VERSION, {
    upgrade(db) {
      db.createObjectStore("snapshot");
      const outbox = db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
      outbox.createIndex("byId", "id", { unique: true });
      db.createObjectStore("meta");
    },
  });
}
