// How login requests reach the server (docs/spec.md §7.1): given up on after a
// while, and with words for no answer.
import { lastSignOut, noteSignOut, rememberSession } from "./signedOut";
import { timed } from "./sync/engine";

export const CANT_REACH = "Can't reach Tally. Check your connection, then try again.";

/** `fetch`, for Better Auth's client. */
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const { pathname } = new URL(input instanceof Request ? input.url : input, window.location.origin);
  const send = () => timed((signal) => fetch(input, { ...init, signal }));
  // Better Auth tells no answer to a session check apart from nobody being signed in.
  if (pathname.endsWith("/get-session")) return send();
  const before = lastSignOut();
  const response = await send().catch(() => Response.json({ message: CANT_REACH }, { status: 503 }));
  if (!response.ok || !pathname.includes("/passkey/verify-")) return response;
  const { session } = (await response.clone().json()) as { session?: { id?: string } };
  if (session?.id === undefined) return response;
  if (lastSignOut() === before) {
    rememberSession(session.id);
    return response;
  }
  // Someone signed out here while the server was checking the passkey. They meant this sign-in too.
  noteSignOut(session.id);
  return Response.json({ message: "Someone signed out on this device. Try again." }, { status: 409 });
}
