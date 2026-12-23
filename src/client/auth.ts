// Login in the browser (docs/spec.md §3.1, §3.7, §7.1): Better Auth's React
// client with the passkey plugin. Pages use the functions and hooks here, not
// Better Auth directly. Every result is an `AuthResult`.
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { REDEEM_HEADER } from "../domain/auth";
import { authFetch } from "./authFetch";
import { stopSync, wipeLocal } from "./data";
import {
  isSignedOut,
  isSignedOutOf,
  noteSignOut,
  owedSignOuts,
  rememberSession,
  SIGNED_OUT_KEY,
  settleSignOut,
  signedOutSnapshot,
  subscribeSignedOut,
} from "./signedOut";
import { backoffDelay } from "./sync/engine";

/** Done, or a message to show. `stay`: the page changes by itself now that someone is signed in, so don't leave it. */
export type AuthResult = { ok: true; stay?: true } | { ok: false; message: string };

const BASE_PATH = "/api/auth";

export const authClient = createAuthClient({ basePath: BASE_PATH, plugins: [passkeyClient()], fetchOptions: { customFetchImpl: authFetch } });

const NOBODY = { data: null, error: null, isPending: false } as const;

/** Render again whenever someone signs out, in any tab. */
function useSignedOut(): void {
  useSyncExternalStore(subscribeSignedOut, signedOutSnapshot, () => null);
}

/** The signed-in user (`data.user`, with `isAdmin`), and whether the check is still pending. Nobody, once this phone has signed out of the session. */
export function useSession(): Pick<ReturnType<typeof authClient.useSession>, "data" | "error" | "isPending"> {
  const session = authClient.useSession();
  useSignedOut();
  const id = session.data?.session?.id;
  const over = session.data ? isSignedOutOf(id) : isSignedOut();
  useEffect(() => {
    if (id === undefined) return;
    if (!over) return rememberSession(id);
    // Forget it here too, or it would stand in for the next one while that is being fetched.
    const held = authClient.$store.atoms.session!;
    held.set({ ...held.get(), data: null });
  }, [id, over]);
  return over ? NOBODY : session;
}

/**
 * `useSession` for the pages that can be opened signed out: pending only until
 * its first answer. While nobody is signed in, Better Auth says pending again
 * for each later check, such as when the signal returns, and a page that went
 * back to its spinner would lose what was typed.
 */
export function usePageSession(): ReturnType<typeof useSession> {
  const session = useSession();
  const [answered, setAnswered] = useState(!session.isPending);
  if (!answered && !session.isPending) setAnswered(true);
  return answered ? { ...session, isPending: false } : session;
}

const UNKNOWN_PASSKEY = "That passkey doesn't open anything here. If your device offers another, try that one.";
export const HAS_PASSKEY = "This device already has a passkey for Tally. Sign in with it.";
const SIGN_IN_FAILED = "Sign-in didn't work. Try again.";

function failed(error: { message?: string; code?: string }, fallback: string): AuthResult {
  return { ok: false, message: error.code === "PASSKEY_NOT_FOUND" ? UNKNOWN_PASSKEY : error.message || fallback };
}

/** Ask the server whether someone is signed in now, and have every page ask too. Rejects when there's no answer. */
export async function checkSession(): Promise<boolean> {
  const { data } = await authClient.getSession({ query: { disableCookieCache: true } });
  if (data) rememberSession(data.session.id);
  authClient.$store.notify("$sessionSignal");
  return data !== null;
}

/** Sign in with any passkey this device holds for Tally. */
export async function signInWithPasskey(): Promise<AuthResult> {
  const result = await authClient.signIn.passkey();
  return result?.error ? failed(result.error, SIGN_IN_FAILED) : { ok: true };
}

/** The same, for a page that has something to offer whoever signs in. */
export async function signInAndStay(): Promise<AuthResult> {
  const result = await signInWithPasskey();
  if (!result.ok) return result;
  return (await checkSession()) ? { ok: true, stay: true } : { ok: false, message: SIGN_IN_FAILED };
}

/**
 * Register a passkey on this device through a setup, invite or device link,
 * and sign in. `name` is the new person's name; a device link ignores it.
 * The token rides in a header on a client made for this one ceremony.
 */
export async function registerWithLink(token: string, name?: string): Promise<AuthResult> {
  const client = createAuthClient({
    basePath: BASE_PATH,
    plugins: [passkeyClient()],
    fetchOptions: { customFetchImpl: authFetch, headers: { [REDEEM_HEADER]: token } },
  });
  const result = await client.passkey.addPasskey({ context: name, createSession: true });
  const problem: { message?: string; code?: string } | null | undefined = result?.error;
  if (problem?.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") {
    // They may be signed in already, if the answer to an earlier try was lost.
    return (await checkSession()) ? { ok: true, stay: true } : { ok: false, message: HAS_PASSKEY };
  }
  if (problem) return failed(problem, "That didn't work. Try again.");
  // The ceremony ran on its own client; tell the shared one a session now exists.
  await checkSession();
  return { ok: true };
}

// Signing out (spec §3.8). The phone's copy goes at once, and its session is
// never used here again (./signedOut.ts). Only the server can end the session
// itself, and it may be out of reach, so that is owed until it has said so.

/** Whether the server has yet to confirm a sign-out made on this phone. */
export function useSignOutOwed(): boolean {
  useSignedOut();
  return owedSignOuts().length > 0;
}

let attempt: Promise<void> | undefined;
let failures = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

async function tryToFinish(): Promise<void> {
  clearTimeout(retry);
  try {
    for (const sessionId of owedSignOuts()) {
      const { error } = await authClient.$fetch("/end-session", { method: "POST", body: { sessionId } });
      if (error) throw error;
      settleSignOut(sessionId);
    }
    failures = 0;
  } catch {
    failures += 1;
    retry = setTimeout(() => void finishSignOut(), backoffDelay(failures));
  }
  // Another tab's sign-out: drop this tab's cards too, now that the phone's copy has gone.
  if (isSignedOut()) stopSync();
}

/** Tell the server about any sign-out it hasn't confirmed, and keep trying. Never rejects. */
function finishSignOut(): Promise<void> {
  attempt ??= tryToFinish().finally(() => {
    attempt = undefined;
  });
  return attempt;
}

let watching = false;

/** Pick up sign-outs owed from an earlier launch or made in another tab. Browser only; once is enough. */
export function watchSignOut(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const finishIfOwed = () => {
    if (owedSignOuts().length > 0) void finishSignOut();
  };
  window.addEventListener("storage", (event) => {
    if (event.key === SIGNED_OUT_KEY) finishIfOwed();
  });
  window.addEventListener("online", finishIfOwed);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") finishIfOwed();
  });
  // Tally may have closed before the copy was deleted.
  if (owedSignOuts().length > 0 && isSignedOut()) void wipeLocal().catch(() => {});
  finishIfOwed();
}

/**
 * Sign out: delete this phone's copy now, and end the session as soon as the
 * server can be told. Resolves without waiting for the server. Rejects only
 * when the phone's storage won't delete the copy.
 */
export async function signOut(): Promise<void> {
  noteSignOut(authClient.$store.atoms.session?.get().data?.session?.id);
  void finishSignOut();
  await wipeLocal().catch(() => {
    throw new Error("This device's storage refused to delete its copy of your cards. Clear this site's data in the browser.");
  });
}
