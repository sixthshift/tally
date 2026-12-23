// The app's own data layer (src/client/data.ts), with only the server swapped
// for the fake: the hooks re-render as the store changes, and signing out
// through src/client/auth.ts wipes the phone's copy.
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { openDB } from "idb";
import { expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, card, check, fakeServer } from "./fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, signedOut: 0 }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: {
    postEntries: (entries: never) => mocks.transport!.postEntries(entries),
    getSnapshot: () => mocks.transport!.getSnapshot(),
  },
}));

vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({
    $fetch: async (path: string) => {
      if (path === "/end-session") mocks.signedOut += 1;
      return { data: { success: true }, error: null };
    },
    $store: { atoms: { session: { get: () => ({ data: { session: { id: "s" } }, isPending: false, error: null, refetch: async () => {} }) } } },
    useSession: () => ({ data: null, isPending: false, error: null }),
  }),
}));

const { logEntry, startLocal, startSync, useCard, useSnapshot, useSyncState } = await import("../../src/client/data");
const { signOut } = await import("../../src/client/auth");

const myer = card("Myer");
const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
mocks.transport = server.transport;

test("pages re-render as the copy loads, as a spend is logged, and as it syncs; sign-out wipes it all", async () => {
  const { result } = renderHook(() => ({ snapshot: useSnapshot(), card: useCard(myer.id), sync: useSyncState() }));
  expect(result.current.snapshot.status).toBe("loading");

  startLocal();
  startSync(ANN.id);
  await waitFor(() => expect(result.current.card?.balanceCents).toBe(5000));
  await waitFor(() => expect(result.current.sync.lastSyncedAt).toBeDefined());
  expect(result.current.snapshot).toMatchObject({ status: "ready", me: { id: ANN.id } });

  // Hold the server, so the spend is visibly pending before it lands.
  const release = server.hold();
  await act(() => logEntry({ cardId: myer.id, kind: "spend", amountCents: 1240 }));
  expect(result.current.card?.balanceCents).toBe(3760);
  expect(result.current.sync.pending).toBe(1);
  expect(result.current.snapshot.entriesFor(myer.id)[0]).toMatchObject({ pending: true, amountCents: 1240 });

  release();
  await waitFor(() => expect(result.current.sync.pending).toBe(0));
  expect(server.entries).toHaveLength(2);
  expect(result.current.card?.balanceCents).toBe(3760);

  await act(() => signOut());
  expect(mocks.signedOut).toBe(1);
  expect(result.current.snapshot.cards).toEqual([]);
  expect(result.current.snapshot.me).toBeUndefined();
  const db = await openDB("tally");
  for (const name of db.objectStoreNames) expect(await db.getAll(name), name).toEqual([]);
  db.close();
});
