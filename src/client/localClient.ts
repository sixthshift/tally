// The phone's data layer, assembled: the local store, the sync engine, and the
// offline-capable writes (docs/spec.md §6, §9). ./data.ts makes the one the
// app uses; tests make their own over fake-indexeddb and a fake transport.
import type { EntryKind } from "../domain/ledger";
import { type EntryRejection, validateEntry } from "../domain/ledger";
import type { EntryView } from "../domain/sync";
import { createLocalStore, type LocalStore, type LocalStoreOptions } from "./store/localStore";
import { mergedEntries } from "./store/view";
import { createSyncEngine, type Rejection, type SavedToDeleted, type SyncEngine, type SyncEnvironment } from "./sync/engine";
import type { Transport } from "./sync/port";

export type LogEntryInput = {
  cardId: string;
  kind: EntryKind;
  /** Integer cents: positive for a spend or top-up, the amount found for a check, 0 for a void. */
  amountCents: number;
  /** The entry a void cancels. */
  refEntryId?: string;
  note?: string;
};

/** The longest note the server takes (src/domain/sync NewEntrySchema). */
export const MAX_NOTE_LENGTH = 200;

/** `logEntry` refused the entry before queueing it. `reason` is the ledger's code, or one of the local ones. */
export class EntryRefusedError extends Error {
  constructor(readonly reason: EntryRejection | "no_local_copy" | "signed_out" | "unknown_card" | "note_too_long") {
    super(REFUSAL_TEXT[reason] ?? "That can't be logged.");
    this.name = "EntryRefusedError";
  }
}

const REFUSAL_TEXT: Partial<Record<EntryRefusedError["reason"], string>> = {
  no_local_copy: "Tally hasn't synced on this device yet.",
  signed_out: "Sign in to log entries.",
  unknown_card: "That card isn't on this device.",
  note_too_long: `Keep the note under ${MAX_NOTE_LENGTH} characters.`,
  amount_not_positive: "Enter an amount above $0.",
  amount_not_integer: "Enter an amount in dollars and cents.",
  amount_negative: "A balance can't be below $0.",
  void_of_void: "An undo can't be undone.",
  void_target_already_voided: "That's already been undone.",
  void_target_not_found: "That entry isn't on this card.",
};

/** A logged entry. `saved` is false when this phone couldn't store it: it counts and will be sent, but closing the app first loses it. */
export type LoggedEntry = EntryView & { saved: boolean };

export type LocalClientOptions = {
  transport: Transport;
  store?: LocalStore;
  storeOptions?: LocalStoreOptions;
  isOnline?: () => boolean;
  now?: () => Date;
  newId?: () => string;
};

export type LocalClient = {
  store: LocalStore;
  engine: SyncEngine;
  logEntry: (input: LogEntryInput) => Promise<LoggedEntry>;
  syncNow: () => Promise<void>;
  wipeLocal: () => Promise<void>;
  /** Start syncing as `userId`, listening to `env` for triggers. */
  startSync: (env: SyncEnvironment, userId: string) => void;
  stopSync: () => void;
  /** The server says nobody is signed in: stop, and make the copy read-only. If another tab signed out, the copy goes here too. */
  sessionEnded: () => Promise<void>;
  /** Hear about entries the server refused. Returns the unsubscribe. */
  onRejected: (listener: (rejections: Rejection[]) => void) => () => void;
  /** Hear about entries the server stored on a deleted card. Returns the unsubscribe. */
  onSavedToDeleted: (listener: (saved: SavedToDeleted[]) => void) => () => void;
};

/**
 * When an entry logged now happened: by the phone's clock, but always after
 * everything the phone already shows for the card (docs/spec.md §5). A clock
 * that runs behind would otherwise file a spend before the check the person is
 * looking at, where it doesn't count. Pure.
 */
function timeAfter(known: readonly EntryView[], now: Date): string {
  return new Date(known.reduce((latest, entry) => Math.max(latest, Date.parse(entry.occurredAt) + 1), now.getTime())).toISOString();
}

function browserOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine !== false;
}

export function createLocalClient({
  transport,
  storeOptions,
  store = createLocalStore(storeOptions),
  isOnline = browserOnline,
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
}: LocalClientOptions): LocalClient {
  const rejectedListeners = new Set<(rejections: Rejection[]) => void>();
  const savedToDeletedListeners = new Set<(saved: SavedToDeleted[]) => void>();
  const engine = createSyncEngine({
    store,
    transport,
    isOnline,
    now,
    onRejected: (rejections) => {
      for (const listener of rejectedListeners) listener(rejections);
    },
    onSavedToDeleted: (saved) => {
      for (const listener of savedToDeletedListeners) listener(saved);
    },
  });

  return {
    store,
    engine,

    async logEntry(input) {
      await store.load();
      const { snapshot, outbox, error } = store.getState();
      if (!snapshot) throw new EntryRefusedError("no_local_copy");
      // Signed out, the copy is read-only (§10).
      if (error === "signed-out") throw new EntryRefusedError("signed_out");
      if (!snapshot.cards.some((card) => card.id === input.cardId)) throw new EntryRefusedError("unknown_card");
      const note = input.note?.trim() || null;
      if (note !== null && note.length > MAX_NOTE_LENGTH) throw new EntryRefusedError("note_too_long");
      const known = mergedEntries(snapshot, outbox).filter((entry) => entry.cardId === input.cardId);
      const entry: EntryView = {
        id: newId(),
        cardId: input.cardId,
        kind: input.kind,
        amountCents: input.amountCents,
        refEntryId: input.refEntryId ?? null,
        note,
        occurredAt: timeAfter(known, now()),
        createdBy: snapshot.me.id,
        createdByName: snapshot.me.name,
      };
      // The server would refuse it anyway; refusing here keeps it out of the outbox.
      const check = validateEntry(entry, known);
      if (!check.ok) throw new EntryRefusedError(check.reason);
      const outcome = await store.addPending(entry);
      if (outcome === "refused") {
        // Signed out, or someone else signed in, through another tab. A sync finds out which.
        void engine.trigger("write");
        throw new EntryRefusedError("signed_out");
      }
      void engine.trigger("write");
      return { ...entry, saved: outcome === "saved" };
    },

    syncNow: () => engine.trigger("manual"),

    async wipeLocal() {
      engine.stop();
      await store.wipe();
    },

    startSync: (env, userId) => engine.start(env, userId),
    stopSync: () => engine.stop(),

    async sessionEnded() {
      engine.stop();
      store.setSync({ error: "signed-out" });
      await store.dropIfTaken();
    },

    onRejected(listener) {
      rejectedListeners.add(listener);
      return () => rejectedListeners.delete(listener);
    },

    onSavedToDeleted(listener) {
      savedToDeletedListeners.add(listener);
      return () => savedToDeletedListeners.delete(listener);
    },
  };
}
