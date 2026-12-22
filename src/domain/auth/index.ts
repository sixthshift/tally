// Login constants both sides share (docs/spec.md §3.1, §3.7). Client-safe.

/** The request header that carries a link's token to /api/auth/passkey/* and /api/invite. A header, not the query, so it never lands in a stored challenge. */
export const REDEEM_HEADER = "x-tally-redeem";

/** One message for every dead link: unknown, used, expired, or a setup link once someone has set up. */
export const DEAD_LINK = "This link has expired or has already been used.";

/** All a live wallet invite tells whoever holds it, before they join. */
export type InviteNames = { inviterName: string; walletName: string };
