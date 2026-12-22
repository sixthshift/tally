// Bundle the server commands into one file: `bun src/cli/build.ts [outfile]`,
// by default .output/cli.mjs. `bun run build` runs it after Vite, which
// empties .output first.
import { resolve } from "node:path";
import { listMigrations } from "../db/migrations/migrate";

const outfile = resolve(process.argv[2] ?? ".output/cli.mjs");
const result = await Bun.build({
  entrypoints: [resolve(import.meta.dirname, "main.ts")],
  target: "bun",
  format: "esm",
  define: {
    // As Vite does for the server, so a missing key or address is refused here too.
    "import.meta.env.PROD": "true",
    // The commands never migrate. They only check that the database is the one this version makes.
    __TALLY_MIGRATIONS__: JSON.stringify(listMigrations().map(({ id, name }) => ({ id, name }))),
  },
});
if (!result.success || result.outputs[0] === undefined) throw new Error(`cli bundle failed: ${result.logs.map((log) => log.message).join("; ")}`);
await Bun.write(outfile, result.outputs[0]);
console.log(`cli: ${outfile}`);
