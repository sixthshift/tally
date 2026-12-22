// The live database, opened beside the running server. Never created and never
// migrated here: that is the server's to do, at start.
import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { databasePath, openExistingDatabase } from "../db/connection/open";
import type { Migration } from "../db/migrations/migrate";
import { Refusal } from "./refusal";

export type KnownMigration = Pick<Migration, "id" | "name">;

/** Whether `db` has had exactly the `known` migrations. */
function matches(db: Database, known: readonly KnownMigration[]): boolean {
  if (!db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'migration'").get()) return false;
  const applied = db.query<KnownMigration, []>("SELECT id, name FROM migration").all();
  const names = new Map(applied.map((m) => [m.id, m.name]));
  return applied.length === known.length && known.every((m) => names.get(m.id) === m.name);
}

/** Open the database in `dir`, which must exist and be the one this version of Tally makes. The caller closes it. */
export function openLiveDatabase(dir: string, known: readonly KnownMigration[]): Database {
  const path = databasePath(dir);
  if (!existsSync(path)) throw new Refusal(`There is no Tally database at ${path}. Start Tally first, or check DATA_DIR.`);
  const db = openExistingDatabase(path);
  try {
    if (!matches(db, known)) {
      throw new Refusal("The database belongs to a different version of Tally. Run this in the container that is running Tally, once Tally has started.");
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
