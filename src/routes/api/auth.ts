import { createRoute } from "@tanstack/react-router";
import { getAuth } from "../../server/auth/auth";
import { CLIENT_IP_HEADER, clientIp, peerOf } from "../../server/auth/clientIp";
import { sessionUser } from "../../server/auth/session";
import { trustedProxyOf } from "../../server/core/config";
import { Route as rootRoute } from "../root";

/**
 * The Better Auth endpoints Tally uses, by method. Everything else Better
 * Auth offers (email and password, social sign-in, account linking, user
 * deletion, ...) answers 404 here, so no sign-up path exists but a link
 * redeemed through passkey registration (docs/spec.md §7.1).
 *
 * Renaming yourself and listing, renaming or removing passkeys are Tally's
 * own server functions (src/server/fns/account.ts), not Better Auth's
 * endpoints: those trusted the session alone, so a stolen cookie could
 * remove the owner's passkeys, and took any name of any length.
 *
 * The session-list endpoints are closed too: nothing uses them, and
 * `/list-sessions` hands raw session tokens to page script.
 */
export const AUTH_ENDPOINTS: Record<"GET" | "POST", readonly string[]> = {
  GET: ["/get-session", "/passkey/generate-register-options", "/passkey/generate-authenticate-options"],
  POST: ["/sign-out", "/passkey/verify-registration", "/passkey/verify-authentication"],
};

const BASE = "/api/auth";

/** Whether Better Auth may answer this request. Pure. */
export function isAllowedAuthRequest(method: string, pathname: string): boolean {
  if (!pathname.startsWith(`${BASE}/`)) return false;
  const endpoint = pathname.slice(BASE.length);
  const allowed = AUTH_ENDPOINTS[method.toUpperCase() as "GET" | "POST"];
  return allowed?.includes(endpoint) ?? false;
}

/**
 * The request as Better Auth sees it: carrying the client's address, worked
 * out from the socket and the trusted proxy alone, in the one header Better
 * Auth's limiter reads. Whatever the client sent under that name is dropped.
 */
function withClientIp(request: Request): Request {
  const headers = new Headers(request.headers);
  headers.delete(CLIENT_IP_HEADER);
  const ip = clientIp(peerOf(request), request.headers.get("x-forwarded-for"), trustedProxyOf());
  if (ip !== undefined) headers.set(CLIENT_IP_HEADER, ip);
  return new Request(request, { headers });
}

/**
 * Better Auth clears the cookie whenever it names no live session. All tabs
 * share that cookie, so a late answer would clear one that someone has signed
 * in with since. Tally leaves it: a dead cookie opens nothing, and the next
 * sign-in replaces it (docs/spec.md §7.1).
 */
function withoutClearedCookies({ headers }: Response): void {
  const kept = headers.getSetCookie().filter((cookie) => !/;\s*max-age=0\s*(;|$)/i.test(cookie));
  headers.delete("set-cookie");
  for (const cookie of kept) headers.append("set-cookie", cookie);
}

/** /api/auth/* — Better Auth, behind the allowlist. Its own limiter counts every request it sees, by client address. */
export async function handleAuth(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (!isAllowedAuthRequest(request.method, pathname)) return Response.json({ message: "Not found" }, { status: 404 });
  const response = await getAuth().handler(withClientIp(request));
  withoutClearedCookies(response);
  // Better Auth says it worked even when its database wouldn't delete the
  // session. Say so instead, so the phone tries again.
  if (pathname === `${BASE}/sign-out` && response.ok && (await sessionUser(request.headers))) {
    return Response.json({ message: "The session couldn't be ended" }, { status: 500 });
  }
  return response;
}

export const authRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/api/auth/$",
  server: {
    handlers: {
      GET: ({ request }) => handleAuth(request),
      POST: ({ request }) => handleAuth(request),
    },
  },
});
