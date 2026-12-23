// Deleting a wallet and Settings' Deleted wallets (docs/spec.md §3.8): what a row says,
// when the section is there at all, and how deleting and restoring come out.
// Only the server is faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { writeAccess } from "../../src/client/access";
import type { DeletedWalletView, WalletView } from "../../src/domain/wallet";
import { NotFoundError } from "../../src/server/core/errors";
import { ANN, WALLET_ID } from "../client/fakes";

const mocks = vi.hoisted(() => ({ deleted: [] as DeletedWalletView[], calls: [] as string[], listFails: false, deleteFails: false }));

vi.mock("../../src/routes/settings/wallet/route", () => ({ Route: { useParams: () => ({ id: "" }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));
vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: null, isPending: false, error: null }) }) }));
vi.mock("../../src/server/fns/invites", () => ({ listInvites: async () => [] }));
vi.mock("../../src/server/fns/wallets", () => ({
  listDeletedWallets: async () => {
    mocks.calls.push("list");
    if (mocks.listFails) throw new TypeError("Failed to fetch");
    return mocks.deleted;
  },
  deleteWallet: async () => {
    if (mocks.deleteFails) throw new NotFoundError();
    mocks.calls.push("delete");
    return { ok: true };
  },
  restoreWallet: async ({ data }: { data: { walletId: string } }) => {
    if (data.walletId === "not-yours") throw new NotFoundError();
    mocks.calls.push(`restore ${data.walletId}`);
    mocks.deleted = mocks.deleted.filter((one) => one.id !== data.walletId);
    return { ok: true };
  },
}));

const { Wallet } = await import("../../src/routes/settings/wallet/page");
const { DeletedWallets } = await import("../../src/routes/settings/components/DeletedWallets");

const HOME: WalletView = { id: WALLET_ID, name: "Home", role: "owner", members: [{ userId: ANN.id, name: "Ann", role: "owner" }], createdAt: "2026-10-01" };
const gone = (id: string, name: string, cardCount: number): DeletedWalletView => ({
  id,
  name,
  cardCount,
  deletedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
});
const restored = vi.fn();
const list = (state: { online: boolean; error?: string }) => (
  <OverlayProvider>
    <DeletedWallets canChange={writeAccess({ hasCopy: true, ...state }).canChange} onRestored={restored} />
  </OverlayProvider>
);
const homePage = () => (
  <OverlayProvider>
    <Wallet wallet={HOME} meId={ANN.id} access={writeAccess({ hasCopy: true, online: true })} />
  </OverlayProvider>
);
const section = () => screen.queryByRole("heading", { name: "Deleted wallets" });

beforeEach(() => Object.assign(mocks, { deleted: [], calls: [], listFails: false, deleteFails: false }));
afterEach(cleanup);

test("a restore says so, its row goes and the page is told to take focus; one that can't happen says why, not about a card", async () => {
  mocks.deleted = [gone("home", "Home", 3), gone("one", "Work", 1), gone("not-yours", "Beach", 0)];
  render(list({ online: true }));
  const user = userEvent.setup();
  const rows = within(await screen.findByRole("list", { name: "Deleted wallets" })).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "Home3 cards · Deleted 2 h agoRestore",
    "Work1 card · Deleted 2 h agoRestore",
    "BeachNo cards · Deleted 2 h agoRestore",
  ]);
  expect(screen.getByText("Restoring a wallet brings back its cards, for everyone who was in it.")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Restore Beach" }));
  expect(await screen.findByText("Couldn't restore Beach")).toBeTruthy();
  expect(screen.getByText("You're not one of its owners any more.")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Restore Home" }));
  expect(await screen.findByText("Home restored")).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Restore Home" })).toBeNull());
  await waitFor(() => expect(restored).toHaveBeenCalled());
});

test("with none, offline or signed out, the section isn't there and nothing is asked when it can't be", async () => {
  const { rerender } = render(list({ online: true }));
  await waitFor(() => expect(mocks.calls).toEqual(["list"]));
  expect(section()).toBeNull();
  mocks.deleted = [gone("home", "Home", 3)];
  rerender(list({ online: false }));
  expect(section()).toBeNull();
  rerender(list({ online: true, error: "signed-out" }));
  expect(section()).toBeNull();
  expect(mocks.calls).toEqual(["list"]);
  rerender(list({ online: true }));
  expect(await screen.findByRole("button", { name: "Restore Home" })).toBeTruthy();
  rerender(list({ online: false }));
  expect(section()).toBeNull();
});

test("a list that couldn't be fetched says so rather than looking empty", async () => {
  mocks.listFails = true;
  render(list({ online: true }));
  expect(await screen.findByText("Couldn't check for deleted wallets. Can't reach Tally. Check your connection, then try again.")).toBeTruthy();
});

test("the confirmation says who can restore it; the message after it has an Undo that restores", async () => {
  render(homePage());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Delete wallet" }));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText("Every card in it goes too, for everyone in it. Any of its owners can restore it in Settings.")).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Delete Home" }));
  expect(await screen.findByText("Home deleted")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Home restored")).toBeTruthy();
  expect(mocks.calls).toContain(`restore ${WALLET_ID}`);
});

test("deleting a wallet another owner has just deleted says it wasn't done", async () => {
  mocks.deleteFails = true;
  render(homePage());
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Delete wallet" }));
  await user.click(screen.getByRole("button", { name: "Delete Home" }));
  expect(await screen.findByText("Someone else has changed this wallet, or removed you from it.")).toBeTruthy();
  expect(screen.queryByText("Home deleted")).toBeNull();
});
