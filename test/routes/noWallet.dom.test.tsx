// Home and Add card for someone in no wallet (docs/spec.md §3.2, §3.5), and a
// wallet that goes while the add form is open. The real pages over a fake
// IndexedDB; only the server and navigation are faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import type { WalletView } from "../../src/domain/wallet";
import { NotFoundError } from "../../src/server/core/errors";
import { ANN, card, fakeServer, WALLET_ID } from "../client/fakes";

const mocks = vi.hoisted(() => ({
  transport: undefined as Transport | undefined,
  sent: [] as { walletId: string; merchant: string }[],
  refuse: undefined as (() => void) | undefined,
}));

vi.mock("../../src/client/transport", () => ({
  serverTransport: { postEntries: (batch: never) => mocks.transport!.postEntries(batch), getSnapshot: () => mocks.transport!.getSnapshot() },
}));
vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }) }));
vi.mock("../../src/server/fns/cards", () => ({
  createCard: async ({ data }: { data: { walletId: string; merchant: string } }) => {
    mocks.sent.push(data);
    if (mocks.refuse) {
      mocks.refuse();
      throw new NotFoundError();
    }
    return { ...data, id: "new" };
  },
}));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const server = fakeServer({ cards: [] });
mocks.transport = server.transport;
const [home] = server.wallets as [WalletView];
const work: WalletView = { ...home, id: "00000000-0000-4000-8000-0000000000ff", name: "Work" };
const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { HomePage } = await import("../../src/routes/home/page");
const { NewCardPage } = await import("../../src/routes/cards/new/page");

const GONE = "The wallet you chose has gone. Choose another.";
const NONE_LEFT = "You're not in a wallet any more, so this card can't be saved.";

const show = (Page: () => React.ReactNode) =>
  render(
    <OverlayProvider>
      <Page />
    </OverlayProvider>
  );
/** The server's answer changes, and this phone hears. */
async function nowIn(...wallets: WalletView[]) {
  server.wallets.splice(0, server.wallets.length, ...wallets);
  await act(() => syncNow());
}
async function fillIn() {
  await userEvent.type(await screen.findByLabelText(/^Merchant/), "Myer");
  await userEvent.type(screen.getByLabelText(/^Balance\b(?!-)/), "50");
  await userEvent.click(screen.getByRole("radio", { name: "Not sure" }));
}
const typed = () => [screen.getByLabelText<HTMLInputElement>(/^Merchant/).value, screen.getByLabelText<HTMLInputElement>(/^Balance\b(?!-)/).value];
const save = () => screen.getByRole<HTMLButtonElement>("button", { name: "Save card" });
const walletField = () => screen.queryByRole("combobox", { name: "Wallet" });

beforeEach(async () => {
  mocks.sent.length = 0;
  mocks.refuse = undefined;
});
afterEach(() => server.cards.splice(0));

// First: the phone has no copy until it runs.
test("before the first sync, neither page says there's no wallet", async () => {
  server.wallets.splice(0);
  const release = server.hold();
  startLocal();
  startSync(ANN.id);
  for (const Page of [HomePage, NewCardPage]) {
    const { unmount } = show(Page);
    expect(await screen.findByText("Getting your cards")).toBeTruthy();
    expect(screen.queryByText("You're not in a wallet")).toBeNull();
    unmount();
  }
  release();
  await act(() => syncNow());
});

test("in no wallet, Home and Add card say so and lead to Settings' wallets", async () => {
  await nowIn();
  for (const Page of [HomePage, NewCardPage]) {
    const { unmount } = show(Page);
    expect(await screen.findByRole("heading", { name: "You're not in a wallet" })).toBeTruthy();
    expect(
      screen.getByText(
        "Every card lives in a wallet. Make one, or ask for an invite to someone else's. If yours was deleted, anyone who owned it can restore it in Settings."
      )
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to wallets" }).getAttribute("href")).toBe("/settings#wallets");
    expect(within(screen.getByRole("main")).getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Add card" })).toBeNull();
    expect(screen.queryByLabelText(/^Merchant/)).toBeNull();
    // The wallet comes back while they look.
    await nowIn(home);
    expect(screen.queryByText("You're not in a wallet")).toBeNull();
    unmount();
    await nowIn();
  }
});

const LEAVE_OPEN = "You weren't in one when this phone last synced. If you've joined one since, its cards will show after the next sync.";
const says = (title: string) => screen.queryByRole("heading", { name: title }) !== null;

test.each([
  ["got no answer", async () => server.fail("network")],
  ["was refused as signed out", async () => server.fail("signed-out")],
  [
    "was offline",
    async () => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      window.dispatchEvent(new Event("offline"));
    },
  ],
])("in no wallet, when the last sync %s: neither page claims it's still so, until a sync works", async (_how, stop) => {
  await nowIn();
  for (const Page of [HomePage, NewCardPage]) {
    const { unmount } = show(Page);
    expect(await screen.findByRole("heading", { name: "You're not in a wallet" })).toBeTruthy();
    await stop();
    await act(() => syncNow());
    expect(says("No wallet on this phone yet")).toBe(true);
    expect(screen.getByText(LEAVE_OPEN)).toBeTruthy();
    expect(says("You're not in a wallet")).toBe(false);
    expect(screen.queryByRole("link", { name: "Go to wallets" })).toBeNull();

    // The signal is back, but the sync it starts hasn't answered: still not known.
    server.fail("ok");
    vi.restoreAllMocks();
    const release = server.hold();
    await act(async () => void window.dispatchEvent(new Event("online")));
    expect(says("No wallet on this phone yet")).toBe(true);
    release();
    await act(() => syncNow());
    expect(says("You're not in a wallet")).toBe(true);
    unmount();
  }
});

test("in a wallet, a failed sync brings up neither message", async () => {
  await nowIn(home);
  server.fail("network");
  await act(() => syncNow());
  for (const Page of [HomePage, NewCardPage]) {
    const { unmount } = show(Page);
    await (Page === HomePage ? screen.findByRole("heading", { name: "No cards yet" }) : screen.findByLabelText(/^Merchant/));
    expect(says("No wallet on this phone yet") || says("You're not in a wallet")).toBe(false);
    unmount();
  }
  server.fail("ok");
  await act(() => syncNow());
});

test("in a wallet with no cards, Home still offers the first card, and Add card the form", async () => {
  await nowIn(home);
  const { unmount } = show(HomePage);
  expect(await screen.findByRole("heading", { name: "No cards yet" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "Add your first card" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /^Archive/ })).toBeTruthy();
  unmount();
  show(NewCardPage);
  await fillIn();
  expect(walletField()).toBeNull();
  await userEvent.click(save());
  await waitFor(() => expect(mocks.sent).toEqual([expect.objectContaining({ walletId: WALLET_ID, merchant: "Myer" })]));
});

test("the chosen wallet goes with one left: what was typed stays, and nothing is sent until they choose", async () => {
  await nowIn(home, work);
  localStorage.setItem("tally:last-wallet", home.id);
  show(NewCardPage);
  await fillIn();
  expect(walletField()!.textContent).toBe("Home");
  await nowIn(work);
  expect(screen.getByText(GONE)).toBeTruthy();
  expect(walletField()!.textContent).toBe("Choose a wallet");
  expect(typed()).toEqual(["Myer", "50"]);

  await userEvent.click(save());
  expect(mocks.sent).toEqual([]);
  expect(document.activeElement).toBe(walletField());

  await userEvent.click(walletField()!);
  await userEvent.click(await screen.findByRole("option", { name: "Work" }));
  // The answer stays on show, though it is now the only wallet.
  expect(walletField()!.textContent).toBe("Work");
  expect(screen.queryByText(GONE)).toBeNull();
  await userEvent.click(save());
  await waitFor(() => expect(mocks.sent).toEqual([expect.objectContaining({ walletId: work.id, merchant: "Myer" })]));
});

test("the only wallet goes: saving is off and says why, and comes back with the wallet", async () => {
  await nowIn(home);
  show(NewCardPage);
  await fillIn();
  await nowIn();
  expect(screen.getByText(NONE_LEFT)).toBeTruthy();
  expect(save().disabled).toBe(true);
  expect(walletField()).toBeNull();
  expect(typed()).toEqual(["Myer", "50"]);

  await nowIn(home);
  expect(screen.queryByText(NONE_LEFT)).toBeNull();
  expect(typed()).toEqual(["Myer", "50"]);
  await userEvent.click(save());
  await waitFor(() => expect(mocks.sent).toEqual([expect.objectContaining({ walletId: home.id })]));
});

test("the server refuses before this phone has heard: it says so, then syncs", async () => {
  await nowIn(home);
  mocks.refuse = () => server.wallets.splice(0);
  show(NewCardPage);
  await fillIn();
  await userEvent.click(save());
  expect(await screen.findByText("That wallet has gone, so the card wasn't saved.")).toBeTruthy();
  expect(await screen.findByText(NONE_LEFT)).toBeTruthy();
  expect(typed()).toEqual(["Myer", "50"]);
});

test("a wallet whose cards are all used up isn't no wallet", async () => {
  server.cards.push(card("Coles", { archivedAt: "2026-10-01T00:00:00.000Z" }));
  await nowIn(home);
  show(HomePage);
  expect(await screen.findByRole("link", { name: "Add card" })).toBeTruthy();
});
