// Making a wallet invite or a device link (docs/spec.md §3.7): for the server
// functions, and for the `device-link` command (src/cli/deviceLink.ts). Who
// may make one is the caller's to check.
import type { Database } from "bun:sqlite";
import { inviteRepository } from "../../db/models/invite/repo";
import { hashToken, LINK_TTL_MS, linkUrl, newToken } from "./tokens";

/** The link's only appearance: the server keeps a hash of its token. */
export type LinkView = { url: string; expiresAt: string };

export function issueLink(db: Database, target: { walletId: string } | { userId: string }, createdBy: string, origin: URL): LinkView {
  const kind = "walletId" in target ? "wallet" : "device";
  const token = newToken();
  const common = { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LINK_TTL_MS[kind]), createdBy };
  const invites = inviteRepository(db);
  const row = "walletId" in target ? invites.create({ kind: "wallet", ...common, ...target }) : invites.create({ kind: "device", ...common, ...target });
  return { url: linkUrl(kind, token, origin), expiresAt: row.expiresAt };
}
