// How login requests reach the server (docs/spec.md §7.1). All tabs share one
// session cookie, so another tab may sign out while a request here is out.
import { lastSignOut, owedSignOut, oweSignOut } from "./signOutMark";
import { timed } from "./sync/engine";

export const CANT_REACH = "Can't reach Tally. Check your connection, then try again.";

const signedOutMeanwhile = () => Response.json({ message: "Someone signed out on this phone. Try again." }, { status: 409 });

/** `fetch`, for Better Auth's client. */
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { pathname } = new URL(input instanceof Request ? input.url : input, window.location.origin);
  const send = () => timed((signal) => fetch(input, { ...init, signal }));
  if (pathname.endsWith("/get-session")) return send();
  // Another tab may have finished the sign-out already, and someone may have signed in since.
  if (pathname.endsWith("/sign-out")) return owedSignOut() === null ? Response.json({ success: true }) : send();
  if (pathname.includes("/passkey/verify-")) {
    // Someone may have signed out while the passkey prompt was open. Their sign-out would end this new session instead of the old one.
    if (owedSignOut() !== null) return signedOutMeanwhile();
    const before = lastSignOut();
    const response = await send().catch(() => Response.json({ message: CANT_REACH }, { status: 503 }));
    if (!response.ok || lastSignOut() === before) return response;
    // Or while the server was answering. That sign-out ended only the old session, so this new one is owed one too.
    oweSignOut();
    return signedOutMeanwhile();
  }
  return send().catch(() => Response.json({ message: CANT_REACH }, { status: 503 }));
}
