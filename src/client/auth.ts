// Login in the browser (docs/spec.md §3.1, §3.7, §7.1): Better Auth's React
// client with the passkey plugin. Pages use the functions and hooks here, not
// Better Auth directly. Every result is an `AuthResult`.
import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/react";
import { useState, useSyncExternalStore } from "react";
import { REDEEM_HEADER } from "../domain/auth";
import { authFetch, CANT_REACH } from "./authFetch";
import { stopSync, wipeLocal } from "./data";
import { OWED_KEY, owedSignOut, oweSignOut, settleSignOut } from "./signOutMark";
import { backoffDelay } from "./sync/engine";

export { CANT_REACH } from "./authFetch";

/** Done, or a message to show. `stay`: the page changes by itself now that someone is signed in, so don't leave it. */
export type AuthResult = { ok: true; stay?: true } | { ok: false; message: string };

const BASE_PATH = "/api/auth";

export const authClient = createAuthClient({ basePath: BASE_PATH, plugins: [passkeyClient()], fetchOptions: { customFetchImpl: authFetch } });

const NOBODY = { data: null, error: null, isPending: false } as const;

/** The signed-in user (`data.user`, with `isAdmin`), and whether the check is still pending. Nobody, while a sign-out is owed. */
export function useSession(): Pick<ReturnType<typeof authClient.useSession>, "data" | "error" | "isPending"> {
  const session = authClient.useSession();
  return useSignOutOwed() ? NOBODY : session;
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

const UNKNOWN_PASSKEY = "That passkey doesn't open anything here. If your phone offers another, try that one.";
export const HAS_PASSKEY = "This device already has a passkey for Tally. Sign in with it.";
const SIGN_IN_FAILED = "Sign-in didn't work. Try again.";

function failed(error: { message?: string; code?: string }, fallback: string): AuthResult {
  return { ok: false, message: error.code === "PASSKEY_NOT_FOUND" ? UNKNOWN_PASSKEY : error.message || fallback };
}

/** Ask the server whether someone is signed in now, and have every page ask too. Rejects when there's no answer. */
async function checkSession(): Promise<boolean> {
  const { data } = await authClient.getSession({ query: { disableCookieCache: true } });
  authClient.$store.notify("$sessionSignal");
  return Boolean(data);
}

export const SIGN_OUT_REFUSED =
  "The server couldn't finish the last sign-out on this phone, so nobody can sign in here yet. Try again. If it keeps happening, tell the person who runs Tally.";

/** Sign in with any passkey this device holds for Tally. */
export async function signInWithPasskey(): Promise<AuthResult> {
  if (!(await finishSignOut())) return { ok: false, message: refused ? SIGN_OUT_REFUSED : CANT_REACH };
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
  if (!(await finishSignOut())) return { ok: false, message: refused ? SIGN_OUT_REFUSED : CANT_REACH };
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

// Signing out (spec §3.8). The phone's copy goes at once. The session can only
// be ended by the server, which may be out of reach, so a mark in localStorage
// (./signOutMark.ts) says a sign-out is owed until the server has confirmed it.
//
// The mark doesn't name the session: page code can't read the cookie, and needn't.
// The browser sends the old cookie by itself, and no sign-in finishes until the
// owed sign-out has (./authFetch.ts), so the cookie names the session to end
// whenever the mark is there. The mark's value is random, so a slow answer to one sign-out
// can't clear the mark of a later one.

/** `cardsGone`: this tab has deleted the phone's copy. */
export type SignOutOwed = { cardsGone: boolean };

// Each tab holds its own, and drops it only once its own session check agrees
// that the old session is gone, whichever tab told the server.
let owed: SignOutOwed | undefined = typeof window !== "undefined" && owedSignOut() !== null ? { cardsGone: false } : undefined;
const owedListeners = new Set<() => void>();

function setOwed(next: SignOutOwed | undefined): void {
  owed = next;
  for (const listener of owedListeners) listener();
}

function subscribeOwed(listener: () => void): () => void {
  owedListeners.add(listener);
  return () => owedListeners.delete(listener);
}

/** Set from the moment someone signs out until the server has confirmed it. Meanwhile Tally acts as signed out. */
export function useSignOutOwed(): SignOutOwed | undefined {
  return useSyncExternalStore(
    subscribeOwed,
    () => owed,
    () => undefined
  );
}

let attempt: Promise<boolean> | undefined;
let failures = 0;
/** Whether the last try failed because the server answered with an error, rather than not at all. */
let refused = false;
let retry: ReturnType<typeof setTimeout> | undefined;

async function tryToFinish(): Promise<boolean> {
  clearTimeout(retry);
  const mark = owedSignOut();
  refused = false;
  try {
    // Not `authClient.signOut()`: that also starts a session check of its own, late enough to interrupt a sign-in.
    const { error: problem } = await authClient.$fetch("/sign-out", { method: "POST", body: {} });
    refused = problem !== null;
    if (problem) throw problem;
    const session = authClient.$store.atoms.session!;
    await session.get().refetch();
    const { data, error, isPending } = session.get();
    const now = owedSignOut();
    // With no mark left, another tab has finished it, and whoever is signed in now came later.
    if (error || isPending || (now !== null && data)) throw new Error("The old session may still be live");
    if (now !== null && now !== mark) throw new Error("Signed out again meanwhile");
    settleSignOut();
    failures = 0;
    setOwed(undefined);
    return true;
  } catch {
    failures += 1;
    retry = setTimeout(() => void finishSignOut(), backoffDelay(failures));
    return false;
  } finally {
    // Another tab's sign-out: drop this tab's cards too, now that the phone's copy has gone.
    stopSync();
  }
}

/** Finish a sign-out the server hasn't confirmed. Resolves to whether nothing is owed any more; never rejects. */
export function finishSignOut(): Promise<boolean> {
  if (!owed && owedSignOut() !== null) setOwed({ cardsGone: false });
  if (!owed) return Promise.resolve(true);
  attempt ??= tryToFinish().finally(() => {
    attempt = undefined;
  });
  return attempt;
}

/** Delete the phone's copy as part of signing out. */
async function deleteCopy(): Promise<void> {
  await wipeLocal();
  if (owed) setOwed({ cardsGone: true });
}

let watching = false;

/** Pick up a sign-out owed from an earlier launch or another tab, and finish it when there's a connection. Browser only; once is enough. */
export function watchSignOut(): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== OWED_KEY || event.newValue === null) return;
    // The tab that wrote it may have finished already, so don't look for the mark.
    if (!owed) setOwed({ cardsGone: false });
    void finishSignOut();
  });
  window.addEventListener("online", () => void finishSignOut());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void finishSignOut();
  });
  if (!owed) return;
  // Tally may have closed before the copy was deleted.
  void deleteCopy().catch(() => {});
  void finishSignOut();
}

/**
 * Sign out: delete this phone's copy now, and end the session as soon as the
 * server can be told. Resolves without waiting for the server. Rejects only
 * when the phone's storage won't delete the copy.
 */
export async function signOut(): Promise<void> {
  oweSignOut();
  setOwed({ cardsGone: false });
  void finishSignOut();
  await deleteCopy().catch(() => {
    throw new Error("This phone's storage refused to delete its copy of your cards. Clear this site's data in the browser.");
  });
}
