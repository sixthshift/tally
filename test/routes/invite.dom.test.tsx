// The invite page (docs/spec.md §3.7): what it says for each answer to its
// look at the link, signed out and signed in. Only the network, the session
// and the route's params are faked.
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DEAD_LINK, REDEEM_HEADER } from "../../src/domain/auth";

const mocks = vi.hoisted(() => ({ user: null as { id: string; name: string } | null, token: "tok" }));

vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ useSession: () => ({ data: mocks.user && { user: mocks.user }, isPending: false, error: null }) }),
}));
vi.mock("../../src/server/fns/invites", () => ({ acceptInvite: async () => ({ walletId: "w" }) }));
vi.mock("../../src/routes/invite/route", () => ({ Route: { useParams: () => ({ token: mocks.token }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const { INVITE_WAIT_MS } = await import("../../src/client/authFlows");
const { InvitePage } = await import("../../src/routes/invite/page");

const NAMES = { inviterName: "Ann", walletName: "Home" };
const NEUTRAL_OUT = "You've been invited to share gift cards. Everyone in the wallet sees its cards and their balances.";
const NEUTRAL_IN = "You're signed in as Bob. Join the wallet you were invited to? Its cards will show alongside yours.";

const fetched = vi.fn<typeof fetch>();
beforeEach(() => {
  mocks.user = null;
  mocks.token = "tok";
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const page = () => (
  <OverlayProvider>
    <InvitePage />
  </OverlayProvider>
);
async function open(answer: Response | Error) {
  if (answer instanceof Error) fetched.mockRejectedValue(answer);
  else fetched.mockResolvedValue(answer);
  render(page());
  await act(async () => {});
}
const lead = () => screen.getByRole("heading", { level: 1, name: "Join a wallet" }).nextElementSibling?.textContent;
const button = (name: string) => screen.queryByRole("button", { name });

test("signed out, live: who invited you and to which wallet, then the name form; the token goes in a header, never the address", async () => {
  await open(Response.json(NAMES));
  expect(lead()).toBe("Ann invited you to the wallet “Home”. Everyone in the wallet sees its cards and their balances.");
  expect(screen.getByLabelText(/^Your name/)).toBeTruthy();
  expect(button("Create passkey")).toBeTruthy();
  expect(fetched).toHaveBeenCalledTimes(1);
  const [url, init] = fetched.mock.calls[0]!;
  expect(url).toBe("/api/invite");
  expect(init).toMatchObject({ method: "POST", headers: { [REDEEM_HEADER]: "tok" } });
  expect(document.title).not.toMatch(/Ann|Home/);
});

test("signed in, live: whose account will join, and Join wallet", async () => {
  mocks.user = { id: "b", name: "Bob" };
  await open(Response.json(NAMES));
  expect(lead()).toBe("You're signed in as Bob. Ann invited you to the wallet “Home”. Join it? Its cards will show alongside yours.");
  expect(button("Join wallet")).toBeTruthy();
});

test("names are text, each kept to itself so one can't reorder the words around it", async () => {
  await open(Response.json({ inviterName: "<b>Ann</b>\u202e", walletName: "<img src=x>" }));
  expect(lead()).toContain("<b>Ann</b>\u202e invited you to the wallet “<img src=x>”.");
  expect(document.querySelector("b, img")).toBeNull();
  expect([...document.querySelectorAll("bdi")].map((name) => name.textContent)).toEqual(["<b>Ann</b>\u202e", "<img src=x>"]);
});

test.each([
  ["signed out", null],
  ["signed in", { id: "b", name: "Bob" }],
])("dead, %s: says so, with nothing to fill in or join", async (_who, user) => {
  mocks.user = user;
  await open(Response.json({ message: DEAD_LINK }, { status: 404 }));
  expect(screen.getByRole("alert").textContent).toBe("This link has expired or has already been used.");
  expect(lead()).toBeUndefined();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link", { name: "Back to cards" })?.getAttribute("href")).toBe(user ? "/" : undefined);
  expect(screen.queryByRole("link", { name: "Sign in" })?.getAttribute("href")).toBe(user ? undefined : "/signin");
});

describe("an answer that doesn't settle it: the words without names, and joining still offered", () => {
  test.each<[string, () => Response | Error]>([
    ["no connection", () => new TypeError("Failed to fetch")],
    ["too many tries", () => Response.json({ message: "Too many attempts." }, { status: 429 })],
    ["a server error", () => Response.json({ message: DEAD_LINK }, { status: 500 })],
    ["someone else's 404", () => new Response("<h1>Not found</h1>", { status: 404 })],
    ["an older server's page", () => new Response("<!doctype html>", { status: 200 })],
    ["names missing", () => Response.json({ inviterName: "Ann" })],
  ])("%s", async (_what, answer) => {
    await open(answer());
    expect(lead()).toBe(NEUTRAL_OUT);
    expect(button("Create passkey")).toBeTruthy();
    cleanup();
    mocks.user = { id: "b", name: "Bob" };
    await open(answer());
    expect(lead()).toBe(NEUTRAL_IN);
    expect(button("Join wallet")).toBeTruthy();
  });
});

test("a spinner for up to 5 seconds, then the words without names; an answer after that changes nothing", async () => {
  vi.useFakeTimers();
  let answer!: (response: Response) => void;
  fetched.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    })
  );
  render(page());
  expect(INVITE_WAIT_MS).toBe(5000);
  await act(() => vi.advanceTimersByTimeAsync(4999));
  expect(screen.getByRole("status")).toBeTruthy();
  expect(button("Create passkey")).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(lead()).toBe(NEUTRAL_OUT);
  await act(async () => answer(Response.json({ message: DEAD_LINK }, { status: 404 })));
  expect(lead()).toBe(NEUTRAL_OUT);
  expect(button("Create passkey")).toBeTruthy();
});

test("another link opened in the same tab is looked at afresh", async () => {
  fetched.mockResolvedValueOnce(Response.json(NAMES)).mockResolvedValueOnce(Response.json({ message: DEAD_LINK }, { status: 404 }));
  const { rerender } = render(page());
  await act(async () => {});
  expect(lead()).toContain("Ann");
  mocks.token = "other";
  rerender(page());
  await act(async () => {});
  expect(screen.getByRole("alert").textContent).toBe(DEAD_LINK);
  expect(lead()).toBeUndefined();
});
