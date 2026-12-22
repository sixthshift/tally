// The commands a person runs on the server, beside the running Tally:
// `bun .output/cli.mjs device-link` and `backup` (docs/spec.md §7.6). Built by
// ./build.ts, so the image needs nothing but .output. No web address reaches them.
import { dataDir } from "../server/core/boot";
import { publicUrl } from "../server/core/config";
import { backup } from "./backup";
import { openLiveDatabase } from "./database";
import { deviceLink } from "./deviceLink";
import { explain, Refusal } from "./refusal";

const USAGE = `Usage: bun .output/cli.mjs <command>

  device-link   Print a link that signs a new device in as the admin
  backup        Write a backup of the database and photos to standard output`;

/** The address links are made for. Always required here: a localhost link would look right and open nothing. */
function origin(): URL {
  try {
    return publicUrl(process.env, true);
  } catch (error) {
    throw new Refusal((error as Error).message);
  }
}

async function run(args: readonly string[]): Promise<number> {
  const [command, ...rest] = args;
  if (rest.length > 0) throw new Refusal(USAGE);
  switch (command) {
    case "device-link": {
      const address = origin();
      const db = openLiveDatabase(dataDir(), __TALLY_MIGRATIONS__);
      try {
        console.log(deviceLink(db, address));
      } finally {
        db.close();
      }
      return 0;
    }
    case "backup":
      return (await backup(dataDir(), __TALLY_MIGRATIONS__)) ? 0 : 1;
    default:
      throw new Refusal(USAGE);
  }
}

// Whatever these create is for their owner alone.
process.umask(0o077);
try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  console.error(explain(error));
  process.exitCode = 1;
}
