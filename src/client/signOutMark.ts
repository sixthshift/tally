// The two notes a sign-out leaves in localStorage, where every tab can read
// them (docs/spec.md §6, §7.1). Neither is a secret or names the session.
//
// - "Owed" is there until the server has confirmed the sign-out.
// - "Last" names the latest sign-out and stays, so a sync can tell that one
//   happened while it was out, finished or not.

export const OWED_KEY = "tally:sign-out-owed";
const LAST_KEY = "tally:last-sign-out";

/** The notes, when localStorage refuses them: kept for as long as this page lives. */
let unstoredOwed: string | null = null;
let unstoredLast: string | null = null;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The sign-out the server hasn't confirmed, or null. */
export function owedSignOut(): string | null {
  return read(OWED_KEY) ?? unstoredOwed;
}

/** The latest sign-out on this phone, confirmed or not. */
export function lastSignOut(): string | null {
  return unstoredLast ?? read(LAST_KEY);
}

/**
 * Note a new sign-out. "Owed" goes first: a sync reads them the other way
 * round, so one that sees the new "last" also sees what is owed.
 */
export function oweSignOut(): void {
  const id = crypto.randomUUID();
  unstoredOwed = null;
  unstoredLast = null;
  try {
    localStorage.setItem(OWED_KEY, id);
    localStorage.setItem(LAST_KEY, id);
  } catch {
    unstoredOwed = id;
    unstoredLast = id;
  }
}

/** The server has confirmed it. */
export function settleSignOut(): void {
  unstoredOwed = null;
  try {
    localStorage.removeItem(OWED_KEY);
  } catch {
    // Refused the note too, so there is none to remove.
  }
}
