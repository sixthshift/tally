// Signing out in the browser (docs/spec.md §3.8): the phone's copy goes at
// once whatever the network does, and a sign-out the server hasn't confirmed
// is owed until it has. The real Better Auth client over a stubbed `fetch`
// that keeps the cookie the way a browser would; the page never sees it.
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, BOB, card, check, fakeServer, freshIndexedDb, type Person } from "./fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined }));
vi.mock("../../src/client/transport", () => ({
  serverTransport: {
    postEntries: (batch: never) => mocks.transport!.postEntries(batch),
    getSnapshot: () => mocks.transport!.getSnapshot(),
  },
}));

type Mode = "ok" | "offline" | "error" | "silent";
let mode: Mode = "ok";
/** The sessions the server holds, and the one this browser's cookie names. */
let sessions = new Map<string, Person>();
let cookie: string | undefined;
let asked: string[] = [];

function signInAs(person: Person): string {
  cookie = crypto.randomUUID();
  sessions.set(cookie, person);
  return cookie;
}

async function answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const path = new URL(String(input), "http://localhost").pathname.replace("/api/auth", "");
  asked.push(path);
  if (mode === "offline") throw new TypeError("Failed to fetch");
  if (mode === "silent") {
    return new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
  }
  if (mode === "error" && path === "/sign-out") return Response.json({ message: "Something went wrong" }, { status: 500 });
  if (path === "/sign-out") {
    if (cookie) sessions.delete(cookie);
    cookie = undefined;
    return Response.json({ success: true });
  }
  if (path === "/get-session") {
    const user = cookie === undefined ? undefined : sessions.get(cookie);
    return Response.json(user ? { user, session: { id: "s", userId: user.id } } : null);
  }
  return Response.json({ message: "Not found" }, { status: 404 });
}

/** Tally as one launch of it: fresh modules over the same storage. */
async function launch() {
  vi.resetModules();
  const data = await import("../../src/client/data");
  const auth = await import("../../src/client/auth");
  auth.watchSignOut();
  data.startLocal();
  const { result } = renderHook(() => ({
    session: auth.useSession(),
    copy: data.useLocalCopy(),
    cards: data.useSnapshot().cards,
    owed: auth.useSignOutOwed(),
  }));
  return { data, auth, view: () => result.current };
}

async function signedInWithACard() {
  const token = signInAs(ANN);
  const app = await launch();
  app.data.startSync(ANN.id);
  await waitFor(() => expect(app.view().cards).toHaveLength(1));
  await waitFor(() => expect(app.view().session.data?.user.id).toBe(ANN.id));
  return { ...app, token };
}

beforeEach(() => {
  mode = "ok";
  sessions = new Map();
  cookie = undefined;
  asked = [];
  localStorage.clear();
  freshIndexedDb();
  const myer = card("Myer");
  mocks.transport = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] }).transport;
  vi.stubGlobal("fetch", answer);
});

afterEach(() => vi.unstubAllGlobals());

test.each<Mode>(["offline", "error", "silent"])("%s: the cards go at once, and the sign-out is owed until the server confirms it", async (failure) => {
  const { auth, view, token } = await signedInWithACard();
  mode = failure;
  await act(() => auth.signOut());
  expect(view().cards).toEqual([]);
  expect(view().owed).toEqual({ cardsGone: true });
  expect(view().session).toMatchObject({ data: null, isPending: false });
  expect(sessions.has(token)).toBe(true);

  if (failure === "silent") return; // Its request is given up on after 15 s; the next test covers finishing.
  mode = "ok";
  await waitFor(async () => {
    window.dispatchEvent(new Event("online"));
    expect(view().owed).toBeUndefined();
  });
  expect(sessions.has(token)).toBe(false);
  expect(view().session).toMatchObject({ data: null, isPending: false, error: null });
});

test("a relaunch still owes it: no session, no cards, and it finishes by itself", async () => {
  const { auth, token } = await signedInWithACard();
  mode = "offline";
  await act(() => auth.signOut());

  const again = await launch();
  expect(again.view()).toMatchObject({ session: { data: null, isPending: false }, cards: [], owed: {} });

  mode = "ok";
  const online = await launch();
  await waitFor(() => expect(online.view().owed).toBeUndefined());
  expect(sessions.has(token)).toBe(false);
  expect(online.view().session.data).toBeNull();
  const last = await launch();
  await waitFor(() => expect(last.view().session.isPending).toBe(false));
  expect(last.view()).toMatchObject({ session: { data: null }, cards: [] });
});

test("closed between the promise and the deletion, the next launch deletes the copy", async () => {
  await signedInWithACard();
  mode = "offline";
  localStorage.setItem("tally:sign-out-owed", "x");
  const again = await launch();
  await waitFor(() => expect(again.view().owed).toEqual({ cardsGone: true }));
  expect(again.view()).toMatchObject({ copy: { present: false }, cards: [] });
});

test("signing in finishes the old session first, so the owed sign-out can't end the new one", async () => {
  const { auth, view, token } = await signedInWithACard();
  mode = "offline";
  await act(() => auth.signOut());
  // Still no signal: signing in says so, and asks the server for no passkey challenge.
  asked = [];
  expect(await act(() => auth.signInWithPasskey())).toEqual({ ok: false, message: auth.CANT_REACH });
  expect(asked).not.toContain("/passkey/generate-authenticate-options");

  mode = "ok";
  asked = [];
  await act(() => auth.signInWithPasskey());
  expect(sessions.has(token)).toBe(false);
  expect(asked.indexOf("/sign-out")).toBeLessThan(asked.indexOf("/passkey/generate-authenticate-options"));
  expect(view().owed).toBeUndefined();

  const bobs = signInAs(BOB);
  window.dispatchEvent(new Event("online"));
  const next = await launch();
  await waitFor(() => expect(next.view().session.data?.user.id).toBe(BOB.id));
  expect(sessions.has(bobs)).toBe(true);
});

test("another open tab is signed out too, and one tab finishing leaves a later sign-in alone", async () => {
  const other = await signedInWithACard();
  mode = "offline";
  localStorage.setItem("tally:sign-out-owed", "x");
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "tally:sign-out-owed", newValue: "x" })));
  await waitFor(() => expect(asked).toContain("/sign-out"));
  expect(other.view().owed).toBeDefined();
  expect(other.view().session.data).toBeNull();

  // The first tab finished it, and Bob signed in there, before this tab got through.
  localStorage.removeItem("tally:sign-out-owed");
  const bobs = signInAs(BOB);
  mode = "ok";
  await waitFor(() => {
    window.dispatchEvent(new Event("online"));
    expect(other.view().owed).toBeUndefined();
  });
  expect(sessions.has(bobs)).toBe(true);
  expect(other.view().session.data?.user.id).toBe(BOB.id);
});

test("a server that keeps refusing the sign-out is what sign-in blames, not the connection", async () => {
  const { auth } = await signedInWithACard();
  mode = "error";
  await act(() => auth.signOut());
  expect(await act(() => auth.signInWithPasskey())).toEqual({ ok: false, message: auth.SIGN_OUT_REFUSED });
  mode = "offline";
  expect(await act(() => auth.signInWithPasskey())).toEqual({ ok: false, message: auth.CANT_REACH });
});

test("no passkey is sent to the server while a sign-out is owed, even one asked for before it", async () => {
  const { auth } = await signedInWithACard();
  localStorage.setItem("tally:sign-out-owed", "x");
  asked = [];
  const { error } = await auth.authClient.$fetch("/passkey/verify-authentication", { method: "POST", body: {} });
  expect(error).toMatchObject({ status: 409 });
  expect(asked).toEqual([]);
});

test("someone signing out while the server checks a passkey signs that new session out too", async () => {
  const { auth } = await signedInWithACard();
  const mark = await import("../../src/client/signOutMark");
  // Another tab's sign-out starts and finishes before this answer arrives.
  vi.stubGlobal("fetch", async () => {
    mark.oweSignOut();
    mark.settleSignOut();
    return Response.json({ session: {} });
  });
  const { error } = await auth.authClient.$fetch("/passkey/verify-authentication", { method: "POST", body: {} });
  expect(error).toMatchObject({ status: 409 });
  vi.stubGlobal("fetch", answer);
  const bobs = signInAs(BOB);
  await act(() => auth.finishSignOut());
  expect(sessions.has(bobs)).toBe(false);
  expect(mark.owedSignOut()).toBeNull();
});

test.each(["while the sign-out is owed", "after it has finished"])("a first sync that began before another tab's sign-out stores nothing %s", async (when) => {
  signInAs(ANN);
  const app = await launch();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { getSnapshot } = mocks.transport!;
  let pulls = 0;
  mocks.transport!.getSnapshot = async () => {
    pulls += 1;
    const snapshot = await getSnapshot();
    await held;
    return snapshot;
  };
  app.data.startSync(ANN.id);
  await waitFor(() => expect(pulls).toBe(1));

  // The other tab: there is no copy on the phone yet for its sign-out to change.
  const mark = await import("../../src/client/signOutMark");
  mark.oweSignOut();
  if (when === "after it has finished") mark.settleSignOut();
  release();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(app.view().cards).toEqual([]);
  const again = await launch();
  await waitFor(() => expect(again.view().copy.loaded).toBe(true));
  expect(again.view().copy.present).toBe(false);
});

test("no sync starts while a sign-out is owed", async () => {
  const app = await signedInWithACard();
  const before = mocks.transport!.getSnapshot;
  const pull = vi.fn(before);
  mocks.transport!.getSnapshot = pull;
  // Another tab has just signed out, and this one hasn't been told yet.
  localStorage.setItem("tally:sign-out-owed", "x");
  await app.data.syncNow();
  expect(pull).not.toHaveBeenCalled();
});
