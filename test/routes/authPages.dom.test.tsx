// What the setup, invite, device-link and sign-in pages say when a step gets
// no answer or a dead link (docs/spec.md §3.7), and what a later session check
// leaves alone. The real Better Auth client over a stubbed `fetch`; only the
// phone's passkeys, the route's params and navigation are faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DEAD_LINK } from "../../src/domain/auth";
import { ANN, BOB } from "../client/fakes";

const mocks = vi.hoisted(() => ({ joinFails: undefined as Error | undefined, joinHangs: false, went: [] as string[] }));
vi.mock("../../src/server/fns/invites", () => ({
  acceptInvite: async () => {
    if (mocks.joinHangs) await new Promise(() => {});
    if (mocks.joinFails) throw mocks.joinFails;
    return { walletId: "w" };
  },
}));
vi.mock("../../src/routes/setup/route", () => ({ Route: { useSearch: () => ({ token: "tok" }) } }));
vi.mock("../../src/routes/invite/route", () => ({ Route: { useParams: () => ({ token: "tok" }) } }));
vi.mock("../../src/routes/link/route", () => ({ Route: { useParams: () => ({ token: "tok" }) } }));
vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate:
    () =>
    async ({ to }: { to: string }) =>
      void mocks.went.push(to),
}));

const CANT_REACH = "Can't reach Tally. Check your connection, then try again.";
const DEAD = () => Response.json({ message: DEAD_LINK }, { status: 404 });

/** What the server answers at each address; an Error is no answer at all. */
let answers: Record<string, () => Response | Error | Promise<Response>>;
let user: typeof ANN | null;
/** The phone's passkeys. */
let phone: { create: () => Promise<unknown>; get: () => Promise<unknown> };
/** How far ahead of the real time it is. */
let clock = 0;
const realNow = Date.now;

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  vi.spyOn(Date, "now").mockImplementation(() => realNow() + clock);
  mocks.joinFails = undefined;
  mocks.joinHangs = false;
  mocks.went = [];
  user = null;
  answers = {
    "/api/auth/get-session": () => Response.json(user && { user, session: { id: "s", userId: user.id } }),
    "/api/invite": () => Response.json({ inviterName: "Ann", walletName: "Home" }),
    "/api/auth/passkey/generate-register-options": () => Response.json({ challenge: "Y2M", user: { id: "Ym9i" } }),
    "/api/auth/passkey/generate-authenticate-options": () => Response.json({ challenge: "Y2M" }),
  };
  // A phone that makes any passkey asked for, and signs in with one it has.
  vi.stubGlobal("PublicKeyCredential", () => {});
  const bytes = new ArrayBuffer(1);
  const made = {
    id: "new",
    rawId: bytes,
    type: "public-key",
    response: { attestationObject: bytes, clientDataJSON: bytes },
    getClientExtensionResults: () => ({}),
  };
  const used = { ...made, response: { authenticatorData: bytes, clientDataJSON: bytes, signature: bytes } };
  phone = { create: async () => made, get: async () => used };
  Object.defineProperty(navigator, "credentials", { configurable: true, value: { create: () => phone.create(), get: () => phone.get() } });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const answer = await answers[new URL(String(input), "http://localhost").pathname]!();
    if (answer instanceof Error) throw answer;
    return answer;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const PAGES: Record<string, () => Promise<() => ReactNode>> = {
  setup: async () => (await import("../../src/routes/setup/page")).SetupPage,
  invite: async () => (await import("../../src/routes/invite/page")).InvitePage,
  "device link": async () => (await import("../../src/routes/link/page")).LinkPage,
  "sign-in": async () => (await import("../../src/routes/signin/page")).SignInPage,
};
async function open(name: string) {
  const Page = await PAGES[name]!();
  render(
    <OverlayProvider>
      <Page />
    </OverlayProvider>
  );
}
const nameField = () => screen.findByLabelText<HTMLInputElement>(/^Your name/);
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const alert = async () => (await screen.findByRole("alert")).textContent;
/** The phone's signal comes back, which makes Better Auth check the session again, if it's been 5 seconds. */
async function signalReturns() {
  clock += 10_000;
  await act(async () => void window.dispatchEvent(new Event("online")));
}

// Chrome's words and Safari's.
describe.each(["Failed to fetch", "Load failed"])("no signal, which this browser calls %s", (words) => {
  test.each(["setup", "invite", "device link"])("%s: Create passkey says Tally can't be reached", async (page) => {
    answers["/api/auth/passkey/generate-register-options"] = () => new TypeError(words);
    await open(page);
    if (page !== "device link") await userEvent.type(await nameField(), "Bob");
    await press("Create passkey");
    expect(await alert()).toBe(CANT_REACH);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(mocks.went).toEqual([]);
  });

  test("Sign in with a passkey says so", async () => {
    answers["/api/auth/passkey/generate-authenticate-options"] = () => new TypeError(words);
    await open("sign-in");
    await press("Sign in with a passkey");
    expect(await alert()).toBe(CANT_REACH);
  });

  test("Join wallet says so, and can be tapped again", async () => {
    user = ANN;
    mocks.joinFails = new TypeError(words);
    await open("invite");
    await press("Join wallet");
    expect(await alert()).toBe(CANT_REACH);
    mocks.joinFails = undefined;
    await press("Join wallet");
    await waitFor(() => expect(mocks.went).toEqual(["/"]));
  });
});

test("a passkey made, and only the session check after it lost, says the same", async () => {
  await open("device link");
  await screen.findByRole("button", { name: "Create passkey" });
  answers["/api/auth/passkey/verify-registration"] = () => Response.json({ id: "p", session: { id: "s" }, user: ANN });
  answers["/api/auth/get-session"] = () => new TypeError("Failed to fetch");
  await press("Create passkey");
  expect(await alert()).toBe(CANT_REACH);
});

test.each(["Create passkey", "Join wallet"])("%s that is never answered gives up after 15 seconds", async (button) => {
  if (button === "Join wallet") user = ANN;
  answers["/api/auth/passkey/generate-register-options"] = () => new Promise(() => {});
  mocks.joinHangs = true;
  await open(button === "Join wallet" ? "invite" : "device link");
  await screen.findByRole("button", { name: button });
  vi.useFakeTimers();
  try {
    screen.getByRole("button", { name: button }).click();
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.getByRole("alert").textContent).toBe(CANT_REACH);
  } finally {
    vi.useRealTimers();
  }
});

describe("a dead link, for someone signed out", () => {
  const ASK = "If you've already used it on this device, sign in. If not, ask for a new link.";
  const RESTART = "If you've already used it on this device, sign in. If not, restart Tally and use the newest link in its log.";
  test.each([
    ["setup", RESTART],
    ["invite", ASK],
    ["device link", ASK],
  ])("%s, refused after Create passkey: a way to sign in, and nothing left to try", async (page, next) => {
    answers["/api/auth/passkey/generate-register-options"] = DEAD;
    await open(page);
    if (page !== "device link") await userEvent.type(await nameField(), "Bob");
    await press("Create passkey");
    expect(await alert()).toBe(DEAD_LINK);
    expect(screen.getByText(next)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/signin");
    expect(screen.queryByRole("button", { name: "Create passkey" })).toBeNull();
  });

  test("a dead invite says the same when it's opened", async () => {
    answers["/api/invite"] = DEAD;
    await open("invite");
    expect(await alert()).toBe(DEAD_LINK);
    expect(screen.getByText(ASK)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/signin");
  });

  test("signed in, joining through a dead invite says so with no Sign in", async () => {
    user = ANN;
    mocks.joinFails = new Error("Not found");
    await open("invite");
    await press("Join wallet");
    expect(await alert()).toBe(DEAD_LINK);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });
});

describe("a later session check", () => {
  test.each(["setup", "invite"])("%s: a typed name and its error stay, and finding someone signed in still changes the page", async (page) => {
    answers["/api/auth/passkey/generate-register-options"] = () => new TypeError("Failed to fetch");
    await open(page);
    await userEvent.type(await nameField(), "Bob");
    await press("Create passkey");
    await alert();

    let answer!: (response: Response) => void;
    answers["/api/auth/get-session"] = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await signalReturns();
    await waitFor(() => expect(answer).toBeDefined());
    expect((await nameField()).value).toBe("Bob");
    expect(await alert()).toBe(CANT_REACH);
    await act(async () => answer(Response.json(null)));
    expect((await nameField()).value).toBe("Bob");

    answers["/api/auth/get-session"] = () => Response.json({ user: ANN, session: { id: "s", userId: ANN.id } });
    await signalReturns();
    expect(await screen.findByText(/You're signed in as Ann\./)).toBeTruthy();
  });

  test.each([
    ["device link", "Create passkey"],
    ["sign-in", "Sign in with a passkey"],
  ])("%s: the busy button stays", async (page, button) => {
    const never = () => new Promise<Response>(() => {});
    answers["/api/auth/passkey/generate-register-options"] = never;
    answers["/api/auth/passkey/generate-authenticate-options"] = never;
    await open(page);
    await press(button);
    const asked = vi.fn(never);
    answers["/api/auth/get-session"] = asked;
    await signalReturns();
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.getByRole<HTMLButtonElement>("button", { name: button }).disabled).toBe(true);
  });
});

describe("signing in from an invite", () => {
  const signIn = () => press("Sign in with a passkey");
  beforeEach(() => {
    answers["/api/auth/passkey/verify-authentication"] = () => {
      user = BOB;
      return Response.json({ session: { id: "s" }, user: BOB });
    };
  });

  test("stays on the invite, which then joins as that person", async () => {
    await open("invite");
    expect(await screen.findByText("Already use Tally?")).toBeTruthy();
    await signIn();
    expect(await screen.findByText(/^You're signed in as Bob\./)).toBeTruthy();
    expect(mocks.went).toEqual([]);
    expect(screen.queryByRole("button", { name: "Create passkey" })).toBeNull();
    await press("Join wallet");
    await waitFor(() => expect(mocks.went).toEqual(["/"]));
  });

  test("signed in, and only the check after it lost: says so, and the page changes when the signal returns", async () => {
    await open("invite");
    await screen.findByText("Already use Tally?");
    answers["/api/auth/get-session"] = () => new TypeError("Failed to fetch");
    await signIn();
    expect(await alert()).toBe(CANT_REACH);
    answers["/api/auth/get-session"] = () => Response.json({ user: BOB, session: { id: "s", userId: BOB.id } });
    await signalReturns();
    expect(await screen.findByRole("button", { name: "Join wallet" })).toBeTruthy();
  });

  test("while one button is busy the other waits", async () => {
    answers["/api/auth/passkey/generate-authenticate-options"] = () => new Promise(() => {});
    await open("invite");
    await signIn();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Create passkey" }).disabled).toBe(true);
  });

  test("a sign-out the server won't confirm doesn't stop someone signing in", async () => {
    localStorage.setItem("tally:signed-out", JSON.stringify([{ id: "old", owed: true }]));
    localStorage.setItem("tally:session", "old");
    answers["/api/auth/end-session"] = () => Response.json({}, { status: 500 });
    answers["/api/auth/passkey/verify-authentication"] = () => {
      user = BOB;
      return Response.json({ user: BOB, session: { id: "s" } });
    };
    await open("invite");
    await signIn();
    expect(await screen.findByRole("button", { name: "Join wallet" })).toBeTruthy();
  });
});

test.each(["sign-in", "invite"])("%s: a passkey the server doesn't know is explained, going by its code", async (page) => {
  answers["/api/auth/passkey/verify-authentication"] = () => Response.json({ code: "PASSKEY_NOT_FOUND", message: "Reworded" }, { status: 401 });
  await open(page);
  await press("Sign in with a passkey");
  expect(await alert()).toBe("That passkey doesn't open anything here. If your device offers another, try that one.");
  expect(mocks.went).toEqual([]);
});

describe("Create passkey on a device that already has one", () => {
  const HAS_PASSKEY = "This device already has a passkey for Tally. Sign in with it.";
  const PAGES_THEN = [
    ["setup", "Tally is set up", "You're signed in as Bob."],
    ["invite", "Join a wallet", /^You're signed in as Bob\./],
    ["device link", "Add this device", "This device is signed in as Bob. Sign out first, then open the link again."],
  ] as const;
  const create = async (page: string) => {
    await open(page);
    if (page !== "device link") await userEvent.type(await nameField(), "Bob");
    await screen.findByRole("button", { name: "Create passkey" });
    phone.create = async () => {
      throw new DOMException("At least one credential matches", "InvalidStateError");
    };
  };

  test.each(PAGES_THEN)("%s, with someone signed in after all: the page changes, and stays", async (page, title, lead) => {
    await create(page);
    // An earlier try signed them in, and its answer was lost.
    user = BOB;
    await press("Create passkey");
    expect(await screen.findByText(lead)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeTruthy();
    expect(screen.queryByText(HAS_PASSKEY)).toBeNull();
    expect(mocks.went).toEqual([]);
  });

  // Only a device link can be refused this way: a new account has no passkey for the device to recognise.
  test("device link, with nobody signed in: a way to sign in", async () => {
    await create("device link");
    await press("Create passkey");
    expect(await alert()).toBe(HAS_PASSKEY);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/signin");
    expect(screen.queryByRole("button", { name: "Create passkey" })).toBeNull();
  });
});
