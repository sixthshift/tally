// What the pages use to read and write cards (docs/spec.md §9): hooks over the
// local copy, and the offline-capable writes. Every page reads from here,
// never from a route loader or a server function, so it works with no signal.
//
//   const { cards, entriesFor } = useSnapshot();
//   const card = useCard(id);
//   const { online, pending, lastSyncedAt, error } = useSyncState();
//   await logEntry({ cardId, kind: "spend", amountCents: 1240 });
//
// Online-only calls (cards, wallets, invites, PIN reveal) go through
// `online()` in ./online.ts instead.
import { useMemo, useSyncExternalStore } from "react";
import type { CardView, CardWithBalance } from "../domain/card";
import { toDateOnly } from "../lib/dates";
import { createOnlineController } from "../lib/useOnline";
import { createLocalClient, type LogEntryInput } from "./localClient";
import type { LeftBehind, LocalState, SyncError } from "./store/localStore";
import { type HistoryRow, type SnapshotView, snapshotView } from "./store/view";
import type { Rejection, SavedToDeleted, SyncEnvironment } from "./sync/engine";
import { serverTransport } from "./transport";

export type { LogEntryInput } from "./localClient";
export { EntryRefusedError, MAX_NOTE_LENGTH } from "./localClient";
export type { HistoryRow, SnapshotView } from "./store/view";
export type { Rejection, SavedToDeleted } from "./sync/engine";

const client = createLocalClient({ transport: serverTransport });
const { store } = client;

// Before the browser has read IndexedDB, and on the server, which renders the
// shell with no data (src/server/shellMode.ts). Hydration renders this too.
const LOADING: LocalState = { status: "loading", outbox: [], unsaved: [], stranded: [], online: true, syncing: false };
const loadingState = () => LOADING;

/** The raw local state, for the few hooks (./access.ts) that need more than the views below. */
export function useLocalState(): LocalState {
  return useSyncExternalStore(store.subscribe, store.getState, loadingState);
}

/** Everything on this phone: cards with balances, wallets, history and audits. */
export function useSnapshot(): SnapshotView {
  const state = useLocalState();
  const today = toDateOnly();
  const { status, snapshot, outbox } = state;
  return useMemo(() => snapshotView({ status, snapshot, outbox }, today), [status, snapshot, outbox, today]);
}

/** One card with its balance, status and days to expiry; undefined while loading or when the phone doesn't have it. */
export function useCard(id: string): CardWithBalance | undefined {
  const { cards } = useSnapshot();
  return useMemo(() => cards.find((card) => card.id === id), [cards, id]);
}

/** The card as the last sync left it, read now rather than at the last render. */
export function lastSyncedCard(id: string): CardView | undefined {
  return store.getState().snapshot?.cards.find((card) => card.id === id);
}

/** A card's history rows, newest first, read now rather than at the last render: right after an entry is logged, it's in them. */
export function currentHistory(cardId: string): HistoryRow[] {
  return snapshotView(store.getState(), toDateOnly()).entriesFor(cardId);
}

/** What `SyncLine` shows. The same shape as its props. */
export type SyncState = {
  online: boolean;
  pending: number;
  /** An entry, this person's or someone else's from this tab, is held in memory only: closing the app would lose it. */
  unsaved?: boolean;
  lastSyncedAt?: string;
  error?: SyncError;
};

export function useSyncState(): SyncState {
  const { online, outbox, unsaved: unsavedIds, stranded, lastSyncedAt, error } = useLocalState();
  const pending = outbox.length;
  const unsaved = unsavedIds.length > 0 || stranded.length > 0;
  return useMemo(() => ({ online, pending, unsaved, lastSyncedAt, error }), [online, pending, unsaved, lastSyncedAt, error]);
}

/** Whether the phone holds a copy (and whose), and whether that is known yet. For the signed-out rules (§10). */
export function useLocalCopy(): { loaded: boolean; present: boolean; userId?: string } {
  const { status, snapshot, userId } = useLocalState();
  return { loaded: status === "ready", present: snapshot !== undefined, userId };
}

/**
 * Log a spend, top-up, balance check or undo (a `void` naming the entry).
 * Instant and offline: the entry counts in every balance at once, waits in the
 * outbox, and a sync starts. `saved` is false on the result when the phone
 * couldn't store it. Throws `EntryRefusedError`, with nothing logged, for an
 * entry the server would refuse, and before the phone's first sync.
 */
export function logEntry(input: LogEntryInput) {
  return client.logEntry(input);
}

/** Sync now, whatever the backoff says. Resolves once it's done; never rejects. A no-op while signed out. */
export function syncNow(): Promise<void> {
  return client.syncNow();
}

/** Stop syncing and delete this phone's copy and this person's queue. Sign-out calls it. */
export function wipeLocal(): Promise<void> {
  return client.wipeLocal();
}

/** Hear about entries the server refused; they are already gone from the outbox. The root toasts them. */
export function onRejected(listener: (rejections: Rejection[]) => void): () => void {
  return client.onRejected(listener);
}

/** Hear about entries the server stored although their card is deleted. The root toasts them. */
export function onSavedToDeleted(listener: (saved: SavedToDeleted[]) => void): () => void {
  return client.onSavedToDeleted(listener);
}

let localStarted = false;

/** Read the local copy and follow the network state. Browser only; once is enough. */
export function startLocal(): void {
  if (localStarted || typeof window === "undefined") return;
  localStarted = true;
  void store.load();
  createOnlineController(window, (online) => store.setSync({ online })).start();
}

let browserEnv: SyncEnvironment | undefined;

/** Sync as the signed-in user: now, and on every trigger from here on. */
export function startSync(userId: string): void {
  if (typeof window === "undefined") return;
  browserEnv ??= { window, document };
  client.startSync(browserEnv, userId);
}

/**
 * Stop syncing: the server says nobody is signed in. The copy stays, read-only,
 * and the sync line says "Sign in to sync", unless another tab signed out and
 * deleted it. Then it goes from this tab too.
 */
export function stopSync(): void {
  void client.sessionEnded();
}

/** Entries the last person logged that hadn't been sent when the copy changed hands. The root toasts it. */
export function useLeftBehind(): LeftBehind | undefined {
  return useLocalState().leftBehind;
}

/** How many entries signing out would delete, counting what other tabs have queued. */
export function unsentCount(): Promise<number> {
  return store.unsentCount();
}

/** Run `reload` once no entry would be lost by it: now, or as soon as the ones only this tab holds are stored or sent. */
export function whenNothingToLose(reload: () => void): void {
  if (!store.holdsUnstored()) {
    reload();
    return;
  }
  const stop = store.subscribe(() => {
    if (store.holdsUnstored()) return;
    stop();
    reload();
  });
}

// Dev and e2e builds only: a handle for driving the data layer from the
// browser before there's UI for it (e2e/offline.spec.ts). A production build
// compiles the whole block out, the dynamic imports with it.
if ((import.meta.env.DEV || __TALLY_E2E__) && typeof window !== "undefined") {
  (window as unknown as { __tally?: unknown }).__tally = {
    logEntry,
    syncNow,
    wipeLocal,
    state: () => store.getState(),
    view: () => snapshotView(store.getState(), toDateOnly()),
    createCard: async (data: Parameters<typeof import("../server/fns/cards").createCard>[0]["data"]) =>
      (await import("../server/fns/cards")).createCard({ data }),
    serverSnapshot: async () => (await import("../server/fns/snapshot")).getSnapshot(),
  };
}
