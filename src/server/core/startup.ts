// What happens once, as the server process starts, before anyone connects
// (src/server/startupPlugin.ts runs it): the configuration is checked, the
// database opened and migrated, and the setup link printed while nobody has
// an account (docs/spec.md §3.1). Skipped while `bun run build` boots the
// built server to prerender the shell, which has none of a deployment's
// environment and must not mint a setup token into a database.
import { BUILD } from "../../lib/version";
import { announceSetup } from "../auth/setup";
import { boot } from "./boot";
import { assertConfigured, isPrerendering } from "./config";
import { getDb } from "./db";

/**
 * Check, open, announce. Any failure stops the process: a start without
 * TALLY_PUBLIC_URL, a good TALLY_SECRET_KEY or a well-formed
 * TALLY_TRUSTED_PROXY prints only the fix-it message (it never contains the
 * key), and a broken volume fails the start, not a user. Nitro catches and
 * logs what a plugin throws and starts anyway, so this exits by itself.
 */
export function startup(env: Record<string, string | undefined> = process.env, exit: (code: number) => void = process.exit): void {
  if (isPrerendering(env)) return;
  try {
    assertConfigured(env);
    boot();
    getDb();
    announceSetup(env);
    console.log(BUILD);
  } catch (error) {
    console.error(`Tally can't start: ${error instanceof Error ? error.message : String(error)}`);
    exit(1);
  }
}
