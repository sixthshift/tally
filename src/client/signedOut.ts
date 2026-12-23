// The sessions this phone has signed out of (docs/spec.md §3.8, §7.1), in
// localStorage, where every tab reads them. One on the list is never used
// again, whatever a late answer says. "Owed" means the server hasn't yet
// confirmed ending it.
//
// The ids are the server's row ids, not the tokens that sign in: knowing one
// allows ending that session and nothing else.

export const SIGNED_OUT_KEY = "tally:signed-out";
const SESSION_KEY = "tally:session";
/** How many finished sign-outs to remember: more than the late answers that could still name one. */
const KEPT = 20;

type SignOut = { id: string; owed: boolean };

/** What localStorage refused to hold, kept for as long as this page lives. */
const unstored = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return unstored.get(key) ?? localStorage.getItem(key);
  } catch {
    return unstored.get(key) ?? null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    unstored.delete(key);
  } catch {
    unstored.set(key, value);
  }
}

function signOuts(): SignOut[] {
  try {
    return JSON.parse(read(SIGNED_OUT_KEY) ?? "[]") as SignOut[];
  } catch {
    return [];
  }
}

function save(next: readonly SignOut[]): void {
  write(SIGNED_OUT_KEY, JSON.stringify(next.filter((signOut, i) => signOut.owed || i >= next.length - KEPT)));
  for (const listener of listeners) listener();
}

/** The session this phone is using. Kept, so that signing out can name it with no signal. */
export function rememberSession(id: string): void {
  if (!isSignedOutOf(id)) write(SESSION_KEY, id);
}

/** Whether session `id` is over for this phone. */
export function isSignedOutOf(id: string | null | undefined): boolean {
  return signOuts().some((signOut) => signOut.id === id);
}

/** Whether the session this phone was last using is over for it. */
export function isSignedOut(): boolean {
  return isSignedOutOf(read(SESSION_KEY));
}

/** Note a sign-out of the phone's session, and of `id` if a tab was using another. */
export function noteSignOut(id?: string): void {
  const ids = new Set([read(SESSION_KEY), id].filter((known) => known != null));
  save([...signOuts().filter((signOut) => !ids.has(signOut.id)), ...[...ids].map((over) => ({ id: over, owed: true }))]);
}

export function owedSignOuts(): string[] {
  return signOuts()
    .filter((signOut) => signOut.owed)
    .map(({ id }) => id);
}

/** The server has ended it. */
export function settleSignOut(id: string): void {
  save(signOuts().map((signOut) => (signOut.id === id ? { id, owed: false } : signOut)));
}

/** Names the latest sign-out on this phone, so a sync can tell that one happened while it was out. */
export function lastSignOut(): string | undefined {
  return signOuts().at(-1)?.id;
}

/** The list as stored: it changes with every sign-out, in any tab. */
export const signedOutSnapshot = () => read(SIGNED_OUT_KEY);

export function subscribeSignedOut(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
