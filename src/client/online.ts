// Online-only calls (docs/spec.md §6, §9): adding and editing cards, wallets,
// invites, photos, PIN reveal. They go straight to the server functions,
// wrapped so that with no network they fail at once with `OfflineError`
// rather than hanging on a request that can't land.
//
//   const saveCard = online(createCard);
//   try { const card = await saveCard({ data: input }); }
//   catch (e) { if (e instanceof OfflineError) … }
//
// Once a wrapped call succeeds, a sync starts, so the local copy picks up
// whatever it changed. So it does when the server answers "Not found": this
// phone shows something that has gone.
import { syncNow } from "./data";

export const OFFLINE_MESSAGE = "You're offline. This needs a connection.";

export class OfflineError extends Error {
  constructor() {
    super(OFFLINE_MESSAGE);
    this.name = "OfflineError";
  }
}

/** Whether the browser says it has a network. True on the server. */
export function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

/** Whether the server refused a call because there's no such thing, or it isn't yours any more. It never says which (docs/spec.md §7.2). */
export function isNotFound(error: unknown): boolean {
  return error instanceof Error && error.message === "Not found";
}

/** `fn`, refused with `OfflineError` before trying when the browser is offline, and followed by a sync when it succeeds or is refused as not found. */
export function online<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args) => {
    if (!isOnline()) throw new OfflineError();
    try {
      const result = await fn(...args);
      void syncNow();
      return result;
    } catch (error) {
      if (isNotFound(error)) void syncNow();
      throw error;
    }
  };
}
