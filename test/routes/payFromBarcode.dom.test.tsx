// Paying from the full-screen barcode (docs/spec.md §3.3, §7.3): the real card
// page over a fake IndexedDB, with only the server, the passkey, the route's
// params and navigation faked. One PIN state serves both places that show it.
import "fake-indexeddb/auto";
import { OverlayProvider, toast } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, card, check, fakeServer } from "../client/fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, cardId: "", reveals: 0, held: undefined as Promise<void> | undefined }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: {
    postEntries: (entries: never) => mocks.transport!.postEntries(entries),
    getSnapshot: () => mocks.transport!.getSnapshot(),
  },
}));
vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signOut: async () => {}, useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }),
}));
vi.mock("../../src/server/fns/reveal", () => ({
  beginReveal: async () => ({}),
  revealPin: async () => {
    mocks.reveals += 1;
    await mocks.held;
    return { pin: "8642" };
  },
}));
vi.mock("../../src/client/passkeyCheck", () => ({ confirmWithPasskey: async () => ({}) }));
vi.mock("../../src/routes/cards/card/route", () => ({ Route: { useParams: () => ({ id: mocks.cardId }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { CardPage } = await import("../../src/routes/cards/card/page");
const { useWaitingToasts } = await import("../../src/components/ui/useWaitingToasts");

const cards = [card("Myer"), card("Used up"), card("Kmart")];
const [myer, usedUp, kmart] = cards as [(typeof cards)[0], (typeof cards)[0], (typeof cards)[0]];
const server = fakeServer({ cards, entries: cards.map((c) => check(c.id, c === usedUp ? 0 : 5000)) });
mocks.transport = server.transport;
mocks.cardId = myer.id;
startLocal();
startSync(ANN.id);

beforeEach(() => {
  mocks.reveals = 0;
});
afterEach(() => {
  mocks.held = undefined;
  mocks.cardId = myer.id;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The overlays as the root mounts them. */
const Overlays = ({ children }: { children: ReactNode }) => <OverlayProvider toasts={useWaitingToasts()}>{children}</OverlayProvider>;
const show = () =>
  render(
    <Overlays>
      <CardPage />
    </Overlays>
  );
const barcode = () => screen.getByRole("dialog", { name: /barcode$/ });
const opener = () => screen.findByRole("button", { name: "Show barcode full screen" });
const pins = () => screen.queryAllByText("8642").length;

test("Log spend there: Cancel and Escape return to the barcode, a double tap on Save logs once and closes both", async () => {
  mocks.cardId = kmart.id;
  show();
  const user = userEvent.setup();
  await user.click(await opener());
  const log = within(barcode()).getByRole("button", { name: "Log spend" });

  await user.click(log);
  await user.click(within(screen.getByRole("dialog", { name: "Log spend" })).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: "Log spend" })).toBeNull();
  expect(barcode()).toBeTruthy();
  expect(document.activeElement).toBe(log);

  await user.click(log);
  // Tab stays in the sheet, not the barcode beneath it.
  await user.tab({ shift: true });
  await user.tab();
  expect(screen.getByRole("dialog", { name: "Log spend" }).contains(document.activeElement)).toBe(true);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Log spend" })).toBeNull();
  expect(barcode()).toBeTruthy();
  expect(server.entries.filter((e) => e.kind === "spend")).toHaveLength(0);

  await user.click(log);
  await user.click(screen.getByRole("button", { name: "5" }));
  const save = screen.getByRole("button", { name: "Save" });
  act(() => {
    save.click();
    save.click();
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByTestId("balance").textContent).toContain("$45.00");
  expect(document.activeElement).toBe(await opener());
  expect(document.body.style.overflow).toBe("");
  await waitFor(() => expect(document.querySelector("[inert]")).toBeNull());
  await waitFor(() => expect(server.entries.filter((e) => e.kind === "spend")).toHaveLength(1));
});

test("one reveal shows the PIN in both places; Hide and closing the barcode clear both", async () => {
  show();
  const user = userEvent.setup();
  await opener();
  expect(screen.getByText(/Needs a connection/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(pins()).toBe(1));
  await user.click(await opener());
  expect(pins()).toBe(2);
  expect(mocks.reveals).toBe(1);
  await user.click(within(barcode()).getByRole("button", { name: "Hide" }));
  expect(pins()).toBe(0);

  await user.click(within(barcode()).getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(pins()).toBe(2));
  await user.click(within(barcode()).getByRole("button", { name: "Close" }));
  expect(pins()).toBe(0);
});

test("a PIN that arrives after the barcode closed is never shown", async () => {
  let release = () => {};
  mocks.held = new Promise((resolve) => {
    release = resolve;
  });
  show();
  const user = userEvent.setup();
  await user.click(await opener());
  await user.click(within(barcode()).getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(mocks.reveals).toBe(1));
  await user.keyboard("{Escape}");
  await act(async () => release());
  expect(pins()).toBe(0);
  expect(screen.getByRole("button", { name: "Reveal PIN" })).toBeTruthy();
});

test("a PIN that arrives while the app is hidden is never shown, there or on return", async () => {
  let release = () => {};
  mocks.held = new Promise((resolve) => {
    release = resolve;
  });
  show();
  const user = userEvent.setup();
  await user.click(await opener());
  await user.click(within(barcode()).getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(mocks.reveals).toBe(1));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await act(async () => release());
  expect(pins()).toBe(0);
  visibility.mockRestore();
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(pins()).toBe(0);
  expect(within(barcode()).getByRole<HTMLButtonElement>("button", { name: "Reveal PIN" }).disabled).toBe(false);
});

test("toasts wait while the barcode is open, those already showing and those that arrive, and work once it closes", async () => {
  show();
  const user = userEvent.setup();
  await opener();
  const reload = vi.fn();
  act(() => void toast({ title: "A new version is ready", action: "Reload", onAction: reload, duration: 0 }));
  expect(screen.getByText("A new version is ready")).toBeTruthy();
  await user.click(await opener());
  expect(screen.queryByText("A new version is ready")).toBeNull();
  act(() => void toast({ title: "Arrived meanwhile", duration: 0 }));
  expect(screen.queryByText("Arrived meanwhile")).toBeNull();
  await user.click(within(barcode()).getByRole("button", { name: "Close" }));
  expect(await screen.findByText("Arrived meanwhile")).toBeTruthy();
  const action = screen.getByRole("button", { name: "Reload" });
  expect(action.closest("[inert]")).toBeNull();
  await user.click(action);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("toasts wait while a balance check's undo is being confirmed, so none covers what it says", async () => {
  show();
  const user = userEvent.setup();
  await opener();
  act(() => void toast({ title: "Over the words", duration: 0 }));
  await user.click(screen.getByRole("button", { name: "Undo starting balance of $50.00" }));
  const dialog = await screen.findByRole("dialog", { name: "Undo the starting balance?" });
  expect(screen.queryByText("Over the words")).toBeNull();
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(await screen.findByText("Over the words")).toBeTruthy();
});

test("a PIN shown for one card is gone on the next, without leaving the page", async () => {
  const view = show();
  const user = userEvent.setup();
  await opener();
  await user.click(screen.getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(pins()).toBe(1));
  mocks.cardId = kmart.id;
  view.rerender(
    <Overlays>
      <CardPage />
    </Overlays>
  );
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Kmart"));
  expect(pins()).toBe(0);
});

test("a used-up card offers Check balance there", async () => {
  mocks.cardId = usedUp.id;
  show();
  const user = userEvent.setup();
  await user.click(await opener());
  expect(within(barcode()).queryByRole("button", { name: "Log spend" })).toBeNull();
  await user.click(within(barcode()).getByRole("button", { name: "Check balance" }));
  expect(screen.getByRole("dialog", { name: "Check balance" })).toBeTruthy();
});

test("signed out: the button is off there, with the card page's reason", async () => {
  mocks.cardId = usedUp.id;
  show();
  await opener();
  server.fail("signed-out");
  await act(() => syncNow());
  await userEvent.click(await opener());
  expect(within(barcode()).getByRole<HTMLButtonElement>("button", { name: "Check balance" }).disabled).toBe(true);
  expect(within(barcode()).getAllByText("Sign in to make changes.").length).toBeGreaterThan(0);
  server.fail("ok");
  await act(() => syncNow());
});

// Last: a sync begun under the fake clock never finishes once the real one is back.
test("the PIN goes from both places when the app is hidden, and after 30 seconds", async () => {
  show();
  const user = userEvent.setup();
  await user.click(await opener());
  const reveal = () => user.click(within(barcode()).getByRole("button", { name: "Reveal PIN" }));
  await reveal();
  await waitFor(() => expect(pins()).toBe(2));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  expect(pins()).toBe(0);
  visibility.mockRestore();

  vi.useFakeTimers({ shouldAdvanceTime: true });
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(within(barcode()).getByRole("button", { name: "Reveal PIN" }));
  await waitFor(() => expect(pins()).toBe(2));
  act(() => void vi.advanceTimersByTime(30_000));
  expect(pins()).toBe(0);
  expect(barcode()).toBeTruthy();
});
