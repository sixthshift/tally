// The secret in a setup, invite or device link, and the link that carries it
// (docs/spec.md §3.1, §3.7). Only `hashToken`'s output is ever stored.
import { createHash, randomBytes } from "node:crypto";
import type { InviteKind } from "../../db/models/invite/repo";

/** How long each kind of link stays usable. */
export const LINK_TTL_MS: Record<InviteKind, number> = {
  wallet: 48 * 60 * 60 * 1000,
  device: 15 * 60 * 1000,
  // Long enough to set up at leisure; a restart issues a fresh one anyway.
  setup: 7 * 24 * 60 * 60 * 1000,
};

/** 32 random bytes, base64url: unguessable, and safe in a URL path or query. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

/** SHA-256, hex. A token has 256 bits of entropy, so a plain hash is enough; no salt or stretching. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** The address a person opens to use a link. */
export function linkUrl(kind: InviteKind, token: string, origin: URL): string {
  switch (kind) {
    case "setup":
      return new URL(`/setup?token=${encodeURIComponent(token)}`, origin).href;
    case "wallet":
      return new URL(`/invite/${encodeURIComponent(token)}`, origin).href;
    case "device":
      return new URL(`/link/${encodeURIComponent(token)}`, origin).href;
  }
}
