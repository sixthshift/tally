// TEST ONLY. POST /api/e2e/person makes a person with a wallet of their own and
// returns a device link for them, so an e2e spec can sign in with a fresh
// passkey without the one-time setup link, which e2e/auth.spec.ts spends.
//
// Doubly fenced: routes.ts adds this route only to a build made with
// TALLY_E2E=1 (__TALLY_E2E__, see src/globals.d.ts), and the handler refuses
// unless TALLY_E2E=1 where it runs too. e2e/playwright.config.ts sets both.
import { createRoute } from "@tanstack/react-router";
import users from "../../db/models/auth/repo";
import invites from "../../db/models/invite/repo";
import wallets from "../../db/models/wallet/repo";
import { hashToken, LINK_TTL_MS, linkUrl, newToken } from "../../server/auth/tokens";
import { publicUrl } from "../../server/core/config";
import { Route as rootRoute } from "../root";

export function e2eEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return __TALLY_E2E__ && env.TALLY_E2E === "1";
}

export async function handleSeedPerson(request: Request): Promise<Response> {
  if (!e2eEnabled()) return new Response("Not found", { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { name?: unknown };
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "E2E";
  const user = users.createUser({ id: crypto.randomUUID(), name });
  const wallet = wallets.create("Home", user.id);
  const token = newToken();
  invites.create({ kind: "device", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LINK_TTL_MS.device), userId: user.id, createdBy: user.id });
  return Response.json({ userId: user.id, walletId: wallet.id, link: linkUrl("device", token, publicUrl()) });
}

// Pure, so a build that doesn't add it to the tree drops it altogether.
export const e2eRoute = /* @__PURE__ */ createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/e2e/person",
  server: {
    handlers: {
      POST: ({ request }) => handleSeedPerson(request),
    },
  },
});
