// `bun run migrate`: apply pending migrations to DATA_DIR's database and say
// what was done. Its own file, not an `import.meta.main` block in migrate.ts:
// the built server bundles migrate.ts into its entry module, where
// `import.meta.main` is true, and would run this on every start.
import { ensureDataDir } from "../../server/core/boot";
import { databasePath, openDatabase } from "../connection/open";
import { migrate } from "./migrate";

const path = databasePath(ensureDataDir());
const db = openDatabase(path);
try {
  const done = migrate(db);
  console.log(done.length === 0 ? `${path}: up to date` : `${path}: applied ${done.map((m) => m.file).join(", ")}`);
} finally {
  db.close();
}
