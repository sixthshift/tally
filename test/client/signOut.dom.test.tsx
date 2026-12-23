// Signing out in the browser (docs/spec.md §3.8): the phone's copy goes at
// once whatever the network does, the session is never used here again, and
// ending it is owed until the server has confirmed it. The real Better Auth client over a stubbed `fetch`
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
/** The sessions the server holds, by id, and the one this browser's cookie names. */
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
  if (mode === "error" && path === "/end-session") return Response.json({ message: "Something went wrong" }, { status: 500 });
  if (path === "/end-session") {
    sessions.delete((JSON.parse(String(init?.body)) as { sessionId: string }).sessionId);
    return Response.json({ success: true });
  }
  if (path === "/get-session") {
    const user = cookie === undefined ? undefined : sessions.get(cookie);
    return Response.json(user ? { user, session: { id: cookie, userId: user.id } } : null);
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
  expect(view().owed).toEqual(true);
  expect(view().session).toMatchObject({ data: null, isPending: false });
  expect(sessions.has(token)).toBe(true);

  if (failure === "silent") return; // Its request is given up on after 15 s; the next test covers finishing.
  mode = "ok";
  await waitFor(async () => {
    window.dispatchEvent(new Event("online"));
    expect(view().owed).toBe(false);
  });
  expect(sessions.has(token)).toBe(false);
  expect(view().session).toMatchObject({ data: null, isPending: false, error: null });
});

test("a relaunch still owes it: no session, no cards, and it finishes by itself", async () => {
  const { auth, token } = await signedInWithACard();
  mode = "offline";
  await act(() => auth.signOut());

  const again = await launch();
  expect(again.view()).toMatchObject({ session: { data: null, isPending: false }, cards: [], owed: true });

  mode = "ok";
  const online = await launch();
  await waitFor(() => expect(online.view().owed).toBe(false));
  expect(sessions.has(token)).toBe(false);
  expect(online.view().session.data).toBeNull();
  const last = await launch();
  await waitFor(() => expect(last.view().session.isPending).toBe(false));
  expect(last.view()).toMatchObject({ session: { data: null }, cards: [] });
});

test("closed between the promise and the deletion, the next launch deletes the copy", async () => {
  await signedInWithACard();
  mode = "offline";
  (await import("../../src/client/signedOut")).noteSignOut();
  const again = await launch();
  await waitFor(() => expect(again.view().copy).toMatchObject({ loaded: true, present: false }));
  expect(again.view()).toMatchObject({ owed: true, cards: [] });
});

test("someone else can sign in while a sign-out is owed, and finishing it ends only the old session", async () => {
  const { auth, view, token } = await signedInWithACard();
  mode = "error";
  await act(() => auth.signOut());
  await waitFor(() => expect(asked).toContain("/end-session"));

  const bobs = signInAs(BOB);
  await act(() => auth.checkSession());
  await waitFor(() => expect(view().session.data?.user.id).toBe(BOB.id));
  expect(view().owed).toBe(true);
  // Bob's next launch, with no signal, isn't mistaken for the session that is over.
  mode = "offline";
  const again = await launch();
  await waitFor(() => expect(again.view().session.error).not.toBeNull());

  mode = "ok";
  window.dispatchEvent(new Event("online"));
  await waitFor(() => expect(sessions.has(token)).toBe(false));
  await waitFor(() => expect(again.view().owed).toBe(false));
  expect(sessions.has(bobs)).toBe(true);
});

test("a late answer naming the old session doesn't bring it back, even once it has ended", async () => {
  const { auth, view, token } = await signedInWithACard();
  await act(() => auth.signOut());
  await waitFor(() => expect(view().owed).toBe(false));
  const late = { user: ANN, session: { id: token, userId: ANN.id } };
  vi.stubGlobal("fetch", async () => Response.json(late));
  await act(() => auth.authClient.$store.atoms.session!.get().refetch());
  expect(view().session.data).toBeNull();
});

test("signing back in waits for the new session rather than calling the old one nobody", async () => {
  const { auth, view } = await signedInWithACard();
  await act(() => auth.signOut());
  await waitFor(() => expect(view().owed).toBe(false));
  signInAs(ANN);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes("/verify-")) return Response.json({ session: { id: cookie } });
    await held;
    return answer(input, init);
  });
  await act(() => auth.authClient.$fetch("/passkey/verify-authentication", { method: "POST", body: {} }));
  // As the passkey client does once it has signed someone in.
  act(() => auth.authClient.$store.notify("$sessionSignal"));
  await waitFor(() => expect(view().session).toMatchObject({ data: null, isPending: true }));
  release();
  await waitFor(() => expect(view().session.data?.user.id).toBe(ANN.id));
});

test("another open tab is signed out too, and one tab finishing leaves a later sign-in alone", async () => {
  const other = await signedInWithACard();
  mode = "offline";
  // The other tab writes the list; this one hears of it as any tab would.
  const key = "tally:signed-out";
  localStorage.setItem(key, JSON.stringify([{ id: other.token, owed: true }]));
  act(() => void window.dispatchEvent(new StorageEvent("storage", { key })));
  await waitFor(() => expect(asked).toContain("/end-session"));
  expect(other.view()).toMatchObject({ owed: true, session: { data: null } });

  // Bob signs in there before this tab gets through.
  const bobs = signInAs(BOB);
  mode = "ok";
  window.dispatchEvent(new Event("online"));
  await waitFor(() => expect(other.view().owed).toBe(false));
  expect(sessions.has(bobs)).toBe(true);
  await act(() => other.auth.checkSession());
  await waitFor(() => expect(other.view().session.data?.user.id).toBe(BOB.id));
});

test("someone signing out while the server checks a passkey signs that new session out too", async () => {
  const { auth, token } = await signedInWithACard();
  const { noteSignOut, owedSignOuts } = await import("../../src/client/signedOut");
  // Another tab's sign-out arrives before this answer does.
  vi.stubGlobal("fetch", async () => {
    noteSignOut();
    return Response.json({ session: { id: "new" } });
  });
  const { error } = await auth.authClient.$fetch("/passkey/verify-authentication", { method: "POST", body: {} });
  expect(error).toMatchObject({ status: 409 });
  expect(owedSignOuts()).toEqual(expect.arrayContaining([token, "new"]));
});

test("with localStorage refusing, signing out still holds for as long as the page lives", async () => {
  const { auth, view, token } = await signedInWithACard();
  const refusing = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Refused", "QuotaExceededError");
  });
  mode = "offline";
  await act(() => auth.signOut());
  expect(view()).toMatchObject({ owed: true, session: { data: null }, cards: [] });
  mode = "ok";
  window.dispatchEvent(new Event("online"));
  await waitFor(() => expect(view().owed).toBe(false));
  expect(sessions.has(token)).toBe(false);
  refusing.mockRestore();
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
  const { noteSignOut, settleSignOut } = await import("../../src/client/signedOut");
  noteSignOut(cookie);
  if (when === "after it has finished") settleSignOut(cookie!);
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
  localStorage.setItem("tally:signed-out", JSON.stringify([{ id: app.token, owed: true }]));
  await app.data.syncNow();
  expect(pull).not.toHaveBeenCalled();
});
