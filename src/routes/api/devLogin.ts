// DEV ONLY. Sign in without a passkey, to look around a dev instance.
// GET /api/dev/signin answers 204 when it's on (the sign-in page asks, to show
// its button); POST signs the browser in as "Dev", an admin with no passkey.
// Having no passkey, Dev also passes the passkey checks on PIN reveal, device
// links and passkey removal (src/server/auth/passkeyCheck.ts `hasPasskey`).
//
// Doubly fenced, like the e2e seed route: routes.ts adds this route only to
// the dev server (import.meta.env.DEV), so a production build doesn't contain
// it; and the handler refuses unless TALLY_DEV_LOGIN=1 where it runs.
import { createRoute } from "@tanstack/react-router";
import { serializeSignedCookie } from "better-call";
import users from "../../db/models/auth/repo";
import wallets from "../../db/models/wallet/repo";
import { FIRST_WALLET_NAME } from "../../domain/wallet";
import { getAuth } from "../../server/auth/auth";
import { Route as rootRoute } from "../root";

/** The dev account's fixed id, so every dev sign-in lands in the same account. */
export const DEV_USER_ID = "00000000-0000-4000-8000-00000000d3e0";

export function devLoginEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return import.meta.env.DEV && env.TALLY_DEV_LOGIN === "1";
}

const notFound = () => new Response("Not found", { status: 404 });

/** The dev account, made on first use with a wallet of its own. */
function devUser() {
  const existing = users.getUser(DEV_USER_ID);
  if (existing) return existing;
  const user = users.createUser({ id: DEV_USER_ID, name: "Dev", isAdmin: true });
  wallets.create(FIRST_WALLET_NAME, user.id);
  return user;
}

export async function handleDevSignIn(request: Request): Promise<Response> {
  if (!devLoginEnabled()) return notFound();
  if (request.method === "GET") return new Response(null, { status: 204 });
  const user = devUser();
  const ctx = await getAuth().$context;
  const session = await ctx.internalAdapter.createSession(user.id);
  const cookie = ctx.authCookies.sessionToken;
  // Better Auth's own attributes for its session cookie: HttpOnly, SameSite=Lax, its lifetime, Secure on https.
  const header = await serializeSignedCookie(cookie.name, session.token, ctx.secret, cookie.attributes);
  return new Response(null, { status: 204, headers: { "Set-Cookie": header } });
}

// Pure, so the production build, which doesn't add it to the tree, drops it altogether.
export const devLoginRoute = /* @__PURE__ */ createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/dev/signin",
  server: {
    handlers: {
      GET: ({ request }) => handleDevSignIn(request),
      POST: ({ request }) => handleDevSignIn(request),
    },
  },
});
