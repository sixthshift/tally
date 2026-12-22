// Sync (docs/spec.md §6): post the outbox in batches, then pull a full
// snapshot. One run at a time; a trigger that lands mid-run queues exactly one
// more, so a write made during a sync is sent by the run after it.
//
// Triggers: app open, the page turning visible, the `online` event, every
// write, and a 60 s tick while visible. After a failure a retry is scheduled
// (5 s, doubling, never past 5 minutes) and the tick waits for it. Every other
// trigger means something changed (a person did something, or the signal came
// back), so it goes at once and the waits start again from 5 s.
import type { CardView } from "../../domain/card";
import type { EntryView, NewEntry, PostRejection } from "../../domain/sync";
import { owedSignOut } from "../signOutMark";
import type { LocalStore, SyncError } from "../store/localStore";
import { classifyTransportError, type Transport, TransportError } from "./port";

/** The server takes at most this many entries per call (src/domain/sync PostEntriesInput). */
export const MAX_BATCH = 200;
export const SYNC_INTERVAL_MS = 60_000;
export const FIRST_BACKOFF_MS = 5_000;
export const MAX_BACKOFF_MS = 5 * 60_000;
/**
 * How long one call to the server may take before sync gives up on it and
 * says "Can't reach Tally". Lie-fi (a connection that is accepted and never
 * answered) otherwise leaves the line on "Sending…" for as long as the
 * browser cares to wait, and no retry is scheduled meanwhile.
 */
export const SYNC_TIMEOUT_MS = 15_000;

export type SyncTrigger = "open" | "visible" | "online" | "write" | "interval" | "retry" | "manual";

/** Triggers the clock fires. The rest go at once, whatever the backoff says, and start it again. */
const TIMED: ReadonlySet<SyncTrigger> = new Set(["interval", "retry"]);

/** An entry the server refused. It's already gone from the outbox and the local view. */
export type Rejection = {
  entry: EntryView;
  reason: PostRejection;
  /** The card it was for, as the phone knew it, so the toast can name it. Undefined if the phone no longer has it. */
  card?: CardView;
};

/** An entry the server stored although its card is deleted. It counts if the card is restored. `card` as in `Rejection`. */
export type SavedToDeleted = Omit<Rejection, "reason">;

/** The slice of `window` and `document` the engine listens to. */
export type SyncEnvironment = {
  window: {
    addEventListener: (type: "online" | "offline", listener: () => void) => void;
    removeEventListener: (type: "online" | "offline", listener: () => void) => void;
  };
  document: {
    visibilityState: string;
    addEventListener: (type: "visibilitychange", listener: () => void) => void;
    removeEventListener: (type: "visibilitychange", listener: () => void) => void;
  };
};

export type SyncEngineOptions = {
  store: LocalStore;
  transport: Transport;
  /** `navigator.onLine`. */
  isOnline: () => boolean;
  now?: () => Date;
  onRejected?: (rejections: Rejection[]) => void;
  onSavedToDeleted?: (saved: SavedToDeleted[]) => void;
};

export type SyncEngine = {
  /** Run a sync now (mid-run: queue one more). Resolves when the run that covers this call has finished. Never rejects. */
  sync: () => Promise<void>;
  /** A trigger fired. Skipped while stopped, and for the tick while backing off or hidden. */
  trigger: (reason: SyncTrigger) => Promise<void>;
  /** Listen for triggers as `userId`, and run the open sync. Calling again with another user switches to them. */
  start: (env: SyncEnvironment, userId: string) => void;
  /** Stop listening and cancel any scheduled retry. A run in flight finishes. */
  stop: () => void;
  /** The consecutive failures so far. */
  failures: () => number;
};

/** How long to wait after `failures` consecutive failures. Pure. */
export function backoffDelay(failures: number): number {
  if (failures <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, FIRST_BACKOFF_MS * 2 ** (failures - 1));
}

/** One call, abandoned (and its request aborted) after SYNC_TIMEOUT_MS, as a network failure. */
export function timed<T>(call: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new TransportError("network"));
    }, SYNC_TIMEOUT_MS);
    call(controller.signal)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

/** What the server is sent: the entry without who-made-it, which the session decides. Pure. */
export function toNewEntry(entry: EntryView): NewEntry {
  return {
    id: entry.id,
    cardId: entry.cardId,
    kind: entry.kind,
    amountCents: entry.amountCents,
    refEntryId: entry.refEntryId,
    note: entry.note,
    occurredAt: entry.occurredAt,
  };
}

export function createSyncEngine({ store, transport, isOnline, now = () => new Date(), onRejected, onSavedToDeleted }: SyncEngineOptions): SyncEngine {
  let userId: string | undefined;
  let env: SyncEnvironment | undefined;
  let failures = 0;
  let retryAt = 0;
  // Applied when the next run starts, not when the trigger fires: a run already
  // out may yet fail, and that failure belongs to the old waits.
  let restartBackoff = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let tick: ReturnType<typeof setInterval> | undefined;
  let current: Promise<void> | undefined;
  let queued: Promise<void> | undefined;

  const failed = (error: unknown) => {
    const kind = classifyTransportError(error);
    const reason: SyncError = kind === "signed-out" ? "signed-out" : isOnline() ? "unreachable" : "offline";
    store.setSync({ error: reason });
    failures += 1;
    const delay = backoffDelay(failures);
    retryAt = now().getTime() + delay;
    clearTimeout(retryTimer);
    if (env) retryTimer = setTimeout(() => void trigger("retry"), delay);
  };

  const runOnce = async () => {
    const user = userId;
    if (user === undefined) return;
    if (restartBackoff) {
      restartBackoff = false;
      failures = 0;
      retryAt = 0;
    }
    store.setSync({ syncing: true, online: isOnline() });
    try {
      // No signal: don't try. The `online` event will.
      if (!isOnline()) {
        store.setSync({ error: "offline" });
        return;
      }
      await store.claimUser(user);
      // Signed out while that ran: there's nobody to sync for.
      if (store.getState().userId !== user) return;
      const generation = store.generation();
      // The session is still alive, but it's over for this phone. Read after the
      // generation, so a sign-out is noticed here or by the checks below.
      if (owedSignOut() !== null) return;

      const outbox = store.getState().outbox;
      for (let start = 0; start < outbox.length; start += MAX_BATCH) {
        const batch = outbox.slice(start, start + MAX_BATCH);
        const result = await timed((signal) => transport.postEntries({ entries: batch.map(toNewEntry), loggedBy: user }, signal)).catch((error: unknown) => {
          if (classifyTransportError(error) === "other-user") return undefined;
          throw error;
        });
        // Someone else is signed in here now. These stay queued for their
        // author, and the pull below says who it is.
        if (result === undefined) break;
        // Signed out, in this tab or another, while the batch was out: nothing here is ours to change any more.
        if (store.generation() !== generation) return;
        const cards = store.getState().snapshot?.cards ?? [];
        const sent = new Map(batch.map((entry) => [entry.id, entry]));
        // Only ids this batch carried: a confused answer can't drop anything else.
        const known = (id: string): SavedToDeleted[] => {
          const entry = sent.get(id);
          return entry ? [{ entry, card: cards.find((card) => card.id === entry.cardId) }] : [];
        };
        const rejections = result.rejected.flatMap(({ id, reason }) => known(id).map((found): Rejection => ({ ...found, reason })));
        const savedToDeleted = (result.onDeleted ?? []).flatMap(known);
        await store.settlePending(
          result.accepted.filter((id) => sent.has(id)),
          rejections.map(({ entry }) => entry.id)
        );
        if (rejections.length > 0) onRejected?.(rejections);
        if (savedToDeleted.length > 0) onSavedToDeleted?.(savedToDeleted);
      }

      const revision = await store.revision();
      const snapshot = await timed((signal) => transport.getSnapshot(signal));
      await store.saveSnapshot(snapshot, now().toISOString(), generation, revision);
      const signedIn = store.getState().userId;
      if (signedIn !== undefined && signedIn !== user && userId === user) {
        // The session changed hands. Go on as the person it belongs to, and send what they had waiting.
        userId = signedIn;
        if (store.getState().outbox.length > 0) void sync();
      }
      failures = 0;
      retryAt = 0;
      clearTimeout(retryTimer);
      store.setSync({ error: undefined });
    } catch (error) {
      failed(error);
    } finally {
      store.setSync({ syncing: false });
    }
  };

  const sync = (): Promise<void> => {
    if (!current) {
      current = runOnce().finally(() => {
        current = undefined;
      });
      return current;
    }
    queued ??= current.then(() => {
      queued = undefined;
      return sync();
    });
    return queued;
  };

  const trigger = (reason: SyncTrigger): Promise<void> => {
    if (!env || userId === undefined) return Promise.resolve();
    if (reason === "interval" && env.document.visibilityState !== "visible") return Promise.resolve();
    if (reason === "interval" && now().getTime() < retryAt) return Promise.resolve();
    if (!TIMED.has(reason)) restartBackoff = true;
    return sync();
  };

  const onOnline = () => {
    // "Offline" was only ever the browser's word; let the sync that follows decide what to say.
    store.setSync({ online: true, ...(store.getState().error === "offline" ? { error: undefined } : {}) });
    void trigger("online");
  };
  const onOffline = () => store.setSync({ online: false, error: "offline" });
  const onVisibility = () => {
    if (env?.document.visibilityState === "visible") void trigger("visible");
  };

  const stop = () => {
    if (env) {
      env.window.removeEventListener("online", onOnline);
      env.window.removeEventListener("offline", onOffline);
      env.document.removeEventListener("visibilitychange", onVisibility);
    }
    env = undefined;
    userId = undefined;
    clearTimeout(retryTimer);
    clearInterval(tick);
    retryTimer = undefined;
    tick = undefined;
  };

  return {
    sync,
    trigger,
    start(nextEnv, nextUser) {
      if (env === nextEnv && userId === nextUser) return;
      stop();
      env = nextEnv;
      userId = nextUser;
      failures = 0;
      retryAt = 0;
      // Signed in (again): the copy is writable until a sync says otherwise.
      if (store.getState().error === "signed-out") store.setSync({ error: undefined });
      env.window.addEventListener("online", onOnline);
      env.window.addEventListener("offline", onOffline);
      env.document.addEventListener("visibilitychange", onVisibility);
      tick = setInterval(() => void trigger("interval"), SYNC_INTERVAL_MS);
      void trigger("open");
    },
    stop,
    failures: () => failures,
  };
}
