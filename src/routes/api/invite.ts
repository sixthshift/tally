import { createRoute } from "@tanstack/react-router";
import users from "../../db/models/auth/repo";
import { DEAD_LINK, type InviteNames, REDEEM_HEADER } from "../../domain/auth";
import { clientIp, limitedAs, peerOf } from "../../server/auth/clientIp";
import { redemption } from "../../server/auth/redeem";
import { trustedProxyOf } from "../../server/core/config";
import { getDb } from "../../server/core/db";
import { TooManyRequestsError } from "../../server/core/errors";
import { Route as rootRoute } from "../root";

/** Looks at invite links, live or not, per client address (docs/spec.md §7.1). Apart from the limits on joining, so looking can't use those up. */
export const LOOK_LIMIT = { windowMs: 60 * 1000, max: 10 };

/**
 * POST /api/invite — who sent a wallet invite and which wallet it is for,
 * without using it up. Works signed out: holding a live link already lets
 * someone join. Any other token, whatever is wrong with it, gets one answer.
 *
 * A POST with the token in a header, so it never lands in an address, a log
 * or a cache. src/server/core/middleware.ts refuses it from another origin.
 */
export function handleInviteLook(request: Request): Response {
  const answer = (body: InviteNames | { message: string }, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  const ip = clientIp(peerOf(request), request.headers.get("x-forwarded-for"), trustedProxyOf());
  if (!users.hitRateLimit(`tally:look:${ip === undefined ? "unknown" : limitedAs(ip)}`, LOOK_LIMIT)) {
    const { message, status } = new TooManyRequestsError();
    return answer({ message }, status);
  }
  const target = redemption(getDb()).check(request.headers.get(REDEEM_HEADER) ?? "");
  if (target?.kind !== "wallet") return answer({ message: DEAD_LINK }, 404);
  return answer({ inviterName: target.inviterName, walletName: target.walletName });
}

export const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/invite",
  server: {
    handlers: {
      POST: ({ request }) => handleInviteLook(request),
    },
  },
});
