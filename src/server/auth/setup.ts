// The first-run link (docs/spec.md §3.1). While the instance has no users,
// every boot replaces any unused setup link with a fresh one and prints it.
import type { Database } from "bun:sqlite";
import { authRepository } from "../../db/models/auth/repo";
import { inviteRepository } from "../../db/models/invite/repo";
import { isPrerendering, publicUrl } from "../core/config";
import { getDb } from "../core/db";
import { hashToken, LINK_TTL_MS, linkUrl, newToken } from "./tokens";

/** Shortest TALLY_SETUP_TOKEN accepted: a guessable fixed token would be an open door. */
export const MIN_FIXED_TOKEN_LENGTH = 32;

/**
 * Issue the setup link when there are no users, and return its URL; null
 * once anyone has an account. `fixedToken` (TALLY_SETUP_TOKEN) replaces the
 * random token, so the e2e server can be set up by a spec that knows it.
 */
export function prepareSetup(db: Database, options: { origin: URL; fixedToken?: string; now?: Date }): string | null {
  const users = authRepository(db);
  const invites = inviteRepository(db);
  if (users.countUsers() > 0) return null;
  const fixed = options.fixedToken?.trim();
  if (fixed !== undefined && fixed.length > 0 && fixed.length < MIN_FIXED_TOKEN_LENGTH) {
    throw new Error(`TALLY_SETUP_TOKEN must be at least ${MIN_FIXED_TOKEN_LENGTH} characters.`);
  }
  const token = fixed || newToken();
  const now = options.now ?? new Date();
  db.transaction(() => {
    invites.deleteUnusedSetup();
    invites.create({ kind: "setup", tokenHash: hashToken(token), expiresAt: new Date(now.getTime() + LINK_TTL_MS.setup) });
  })();
  return linkUrl("setup", token, options.origin);
}

/**
 * Boot step (src/server.ts): print the setup link while nobody has an
 * account. The link is the one secret Tally deliberately logs, because the
 * log is the only place the operator can read it from.
 */
export function announceSetup(env: Record<string, string | undefined> = process.env): void {
  if (isPrerendering(env)) return;
  const url = prepareSetup(getDb(), { origin: publicUrl(env), fixedToken: env.TALLY_SETUP_TOKEN });
  if (url) console.log(`Tally has no users yet. Open this link to set it up; it works once, and a restart replaces it:\n\n  ${url}\n`);
}
