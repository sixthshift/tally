// The deleted-cards page (docs/spec.md §3.4): what a row says, and how a
// restore that works, and one that doesn't, come out. Only the server is faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import type { DeletedCardView } from "../../src/domain/card";
import { NotFoundError } from "../../src/server/core/errors";
import { ANN, BOB, card, fakeServer, WALLET_ID } from "../client/fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, deleted: [] as DeletedCardView[], restored: [] as string[] }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: { postEntries: (batch: never) => mocks.transport!.postEntries(batch), getSnapshot: () => mocks.transport!.getSnapshot() },
}));
vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }) }));
vi.mock("../../src/server/fns/cards", () => ({
  listDeletedCards: async () => mocks.deleted,
  restoreCard: async ({ data }: { data: { id: string } }) => {
    if (data.id === "left") throw new NotFoundError();
    mocks.restored.push(data.id);
    mocks.deleted = mocks.deleted.filter((one) => one.id !== data.id);
    return { ok: true };
  },
}));

const server = fakeServer({ cards: [card("Coles")] });
mocks.transport = server.transport;
const { startLocal, startSync } = await import("../../src/client/data");
const { DeletedCardsPage } = await import("../../src/routes/archive/deleted/page");

const gone = (id: string, merchant: string, by: typeof ANN): DeletedCardView => ({
  id,
  walletId: WALLET_ID,
  merchant,
  label: null,
  currency: "AUD",
  balanceCents: 3760,
  deletedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  deletedById: by.id,
  deletedByName: by.name,
});

test("a restore says so, its row goes and focus stays on the page; one that can't happen says why and keeps its row", async () => {
  mocks.deleted = [gone("back", "Myer", BOB), gone("left", "Kmart", ANN)];
  startLocal();
  startSync(ANN.id);
  render(
    <OverlayProvider>
      <DeletedCardsPage />
    </OverlayProvider>
  );
  const user = userEvent.setup();
  const list = await screen.findByRole("list", { name: "Deleted cards" });
  const rows = within(list).getAllByRole("listitem");
  expect(rows[0]!.textContent).toBe("Myer$37.60Deleted by Bob · 2 h agoRestore");
  expect(rows[1]!.textContent).toContain("Deleted by You · 2 h ago");

  await user.click(screen.getByRole("button", { name: "Restore Myer" }));
  expect(await screen.findByText("Myer restored")).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Restore Myer" })).toBeNull());
  await waitFor(() => expect(document.activeElement?.textContent).toMatch(/^Anyone who was in the wallet when a card was deleted can restore it/));

  await user.click(screen.getByRole("button", { name: "Restore Kmart" }));
  expect(await screen.findByText("Couldn't restore Kmart")).toBeTruthy();
  expect(screen.getByText("It isn't in any of your wallets any more.")).toBeTruthy();
  expect(mocks.restored).toEqual(["back"]);
});

test("with none to show it doesn't say there are none: some may not be yours to restore", async () => {
  mocks.deleted = [];
  render(
    <OverlayProvider>
      <DeletedCardsPage />
    </OverlayProvider>
  );
  expect(await screen.findByRole("heading", { name: "Nothing to restore" })).toBeTruthy();
});
