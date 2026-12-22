// `device-link`: the way back in for an admin who has lost every device
// (docs/spec.md §3.7, §7.6). It asks for no passkey, because whoever can run
// it already controls the server. Only ever for the admin, who can make
// everyone else's links in Settings.
import type { Database } from "bun:sqlite";
import { authRepository } from "../db/models/auth/repo";
import { issueLink } from "../server/auth/issueLink";
import { LINK_TTL_MS } from "../server/auth/tokens";
import { Refusal } from "./refusal";

/** Make the link, and return what to print. The link is in it, so it goes to the terminal and nowhere else. */
export function deviceLink(db: Database, origin: URL): string {
  const people = authRepository(db).listUsers();
  if (people.length === 0) throw new Refusal("Nobody has an account yet. Use the setup link instead: it is in Tally's log (docker compose logs tally).");
  const admin = people.find((someone) => someone.isAdmin);
  if (!admin) throw new Refusal("This Tally has no admin, so there is nobody to make a link for.");
  // Made in the admin's own name, so their "Sign out my other devices" cancels it like any other.
  const link = issueLink(db, { userId: admin.id }, admin.id, origin);
  const until = new Date(link.expiresAt).toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
  return `This link signs a new device in as ${admin.name}, the admin:

  ${link.url}

It works once, for ${LINK_TTL_MS.device / 60_000} minutes (until ${until} UTC). Whoever opens it first gets ${admin.name}'s account, so don't share it.
Once you're in, go to Settings › Devices and remove the passkeys of the devices you lost.
`;
}
