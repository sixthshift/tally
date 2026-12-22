// A fake server behind the sync port, and a fake window/document for the
// engine's triggers. The server keeps entries the way the real one must
// (docs/spec.md §6): idempotent on id, each refusal with a reason, the full
// snapshot on every pull.
import { IDBDatabase, IDBFactory } from "fake-indexeddb";
import { vi } from "vitest";
import type { SyncEnvironment } from "../../src/client/sync/engine";
import { type Transport, TransportError, type TransportFailure } from "../../src/client/sync/port";
import type { CardView } from "../../src/domain/card";
import { validateEntry } from "../../src/domain/ledger";
import type { EntryView, NewEntry, PostEntriesResult, Snapshot } from "../../src/domain/sync";
import type { WalletView } from "../../src/domain/wallet";

/** A fresh, empty IndexedDB for the next store to open. */
export function freshIndexedDb(): void {
  globalThis.indexedDB = new IDBFactory();
}

/** Make every IndexedDB write fail, as a full or withdrawn storage does. Reads still work. Undo with `mockRestore()`. */
export function refuseStorageWrites() {
  const transaction = IDBDatabase.prototype.transaction;
  return vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementation(function (this: IDBDatabase, ...args: Parameters<typeof transaction>) {
    if (args[1] === "readwrite") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    return transaction.apply(this, args);
  });
}

export type Person = { id: string; name: string; isAdmin: boolean };

export const ANN: Person = { id: "00000000-0000-4000-8000-0000000000a1", name: "Ann", isAdmin: true };
export const BOB: Person = { id: "00000000-0000-4000-8000-0000000000b2", name: "Bob", isAdmin: false };

export const WALLET_ID = "00000000-0000-4000-8000-00000000000f";

export function card(merchant: string, overrides: Partial<CardView> = {}): CardView {
  return {
    id: crypto.randomUUID(),
    walletId: WALLET_ID,
    merchant,
    label: null,
    number: "6280001234567890",
    hasPin: true,
    barcode: "code128",
    currency: "AUD",
    expiresOn: null,
    noExpiry: false,
    balanceUrl: null,
    notes: null,
    archivedAt: null,
    photos: [],
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    ...overrides,
  };
}

/** A starting balance check, as the server would hold it. */
export function check(cardId: string, amountCents: number, by: Person = ANN): EntryView {
  return {
    id: crypto.randomUUID(),
    cardId,
    kind: "check",
    amountCents,
    refEntryId: null,
    note: null,
    occurredAt: "2026-10-01T00:00:00.000Z",
    createdBy: by.id,
    createdByName: by.name,
  };
}

type Mode = "ok" | TransportFailure;

/**
 * An in-memory server. `as(person)` decides whose session the next calls
 * carry; `fail(kind)` makes every call fail that way until `fail("ok")`;
 * `hold()` parks calls until the returned release is called.
 */
export function fakeServer(options: { cards: CardView[]; entries?: EntryView[]; people?: Person[] }) {
  const cards = [...options.cards];
  const entries: EntryView[] = [...(options.entries ?? [])];
  const people = options.people ?? [ANN, BOB];
  let session: Person = people[0]!;
  let mode: Mode = "ok";
  let held: Promise<void> | undefined;
  const posted: NewEntry[][] = [];
  let pulls = 0;
  /** Card ids whose entries are refused as not found, as if moved to a wallet nobody here is in. */
  const deleted = new Set<string>();

  const gate = async () => {
    await held;
    if (mode !== "ok") throw new TransportError(mode);
  };

  const wallet: WalletView = {
    id: WALLET_ID,
    name: "Home",
    role: "owner",
    members: people.map((p) => ({ userId: p.id, name: p.name, role: "owner" as const })),
    createdAt: "2026-10-01T00:00:00.000Z",
  };

  const wallets = [wallet];

  const transport: Transport = {
    async postEntries({ entries: batch, loggedBy }): Promise<PostEntriesResult> {
      posted.push(batch);
      await gate();
      if (loggedBy !== session.id) throw new TransportError("other-user");
      const result: PostEntriesResult = { accepted: [], rejected: [] };
      for (const entry of batch) {
        if (entries.some((e) => e.id === entry.id)) {
          result.accepted.push(entry.id);
          continue;
        }
        if (!cards.some((c) => c.id === entry.cardId) || deleted.has(entry.cardId)) {
          result.rejected.push({ id: entry.id, reason: "not_found" });
          continue;
        }
        const stored: EntryView = { ...entry, createdBy: session.id, createdByName: session.name };
        const check = validateEntry(stored, entries);
        if (!check.ok) {
          result.rejected.push({ id: entry.id, reason: check.reason });
          continue;
        }
        entries.push(stored);
        result.accepted.push(entry.id);
      }
      return result;
    },
    async getSnapshot(): Promise<Snapshot> {
      pulls += 1;
      await gate();
      const visible = cards.filter((c) => !deleted.has(c.id));
      return {
        me: { ...session },
        wallets: [...wallets],
        cards: visible,
        entries: entries.filter((e) => visible.some((c) => c.id === e.cardId)),
        audits: [],
        serverTime: new Date().toISOString(),
      };
    },
  };

  return {
    transport,
    entries,
    cards,
    /** The wallets the session is in. Its cards aren't tied to them. */
    wallets,
    posted,
    pulls: () => pulls,
    as(person: Person) {
      session = person;
    },
    fail(next: Mode) {
      mode = next;
    },
    deleteCard(id: string) {
      deleted.add(id);
    },
    /** Park every call until the returned function is called. */
    hold(): () => void {
      let release = () => {};
      held = new Promise<void>((resolve) => {
        release = () => {
          held = undefined;
          resolve();
        };
      });
      return release;
    },
  };
}

/** A window and document that the test drives: online, offline, visibility. */
export function fakeEnvironment() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  return {
    env: { window: win, document: doc } as unknown as SyncEnvironment,
    goOnline: () => win.dispatchEvent(new Event("online")),
    goOffline: () => win.dispatchEvent(new Event("offline")),
    setVisible(visible: boolean) {
      doc.visibilityState = visible ? "visible" : "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

/** Let pending promise chains and IndexedDB's setImmediate tasks run. */
export async function settle(rounds = 5): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
}
