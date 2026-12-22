import { Database } from "bun:sqlite";
import { join } from "node:path";
import { dataDir } from "../../server/core/boot";

export const DB_FILE = "tally.db";

/** Path of the SQLite file inside the runtime volume. */
export function databasePath(dir: string = dataDir()): string {
  return join(dir, DB_FILE);
}

/**
 * How long a write waits for another process's. The server is not always
 * alone: src/cli/ writes beside it, and Bun's default is to fail at once.
 * SQLite doesn't wait when a transaction has read before it writes, so one
 * that does must start as `.immediate()`.
 */
const BUSY_TIMEOUT_MS = 5000;

function configure(db: Database): Database {
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  db.exec("PRAGMA foreign_keys = ON");
  return db;
}

/** Open (creating if needed) a database with WAL journaling and foreign keys on. */
export function openDatabase(path: string): Database {
  const db = configure(new Database(path, { create: true, strict: true }));
  db.exec("PRAGMA journal_mode = WAL");
  return db;
}

/** Open a database that must already exist, changing nothing about it. Throws if it is missing. */
export function openExistingDatabase(path: string): Database {
  return configure(new Database(path, { readwrite: true, create: false, strict: true }));
}
