// drizzle-kit config. Used only to *generate* migration SQL from
// src/db/models/**/schema.ts — `src/db/migrations/migrate.ts` is what applies
// migrations, and `migrations/NNN_name.sql` is what a database is built from.
//
//   bun run db:generate          # writes SQL into .drizzle/
//   # review it, then copy the statements into src/db/migrations/NNN_name.sql
//
// drizzle-kit names files its own way and keeps a journal beside them, neither
// of which this project's runner reads; generating into a scratch directory
// keeps one numbering scheme and one runner.
import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/models/**/schema.ts",
  out: "./.drizzle",
});
