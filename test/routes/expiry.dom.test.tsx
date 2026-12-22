// Asking about expiry (docs/spec.md §3.2, §3.4, §3.5), through the real pages
// over a fake IndexedDB: the add form's question, Home's quiet line, and Edit.
// Only the server, the route's params and navigation are faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, expect, test, vi } from "vitest";
import { META_KEY, openTallyDb, SNAPSHOT_KEY } from "../../src/client/store/db";
import type { Transport } from "../../src/client/sync/port";
import type { CardView } from "../../src/domain/card";
import { CardForm } from "../../src/routes/cards/components/CardForm";
import { emptyValues, toNewCard } from "../../src/routes/cards/components/formRules";
import { ANN, card, check, fakeServer, WALLET_ID } from "../client/fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, cardId: "", patches: [] as unknown[] }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: {
    postEntries: (entries: never) => mocks.transport!.postEntries(entries),
    getSnapshot: () => mocks.transport!.getSnapshot(),
  },
}));
vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signOut: async () => {}, useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }),
}));
vi.mock("../../src/server/fns/cards", () => ({
  updateCard: async ({ data }: { data: { patch: unknown } }) => {
    mocks.patches.push(data.patch);
  },
}));
vi.mock("../../src/routes/cards/edit/route", () => ({ Route: { useParams: () => ({ id: mocks.cardId }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { HomePage } = await import("../../src/routes/home/page");
const { EditCardPage } = await import("../../src/routes/cards/edit/page");

const myer = card("Myer");
const coles = card("Coles");
const dated = card("Dated", { expiresOn: "2099-01-01" });
const usedUp = card("Used up");
const archived = card("Archived", { archivedAt: "2026-10-01T00:00:00.000Z" });
const cards = [myer, coles, dated, usedUp, archived];
const server = fakeServer({ cards, entries: cards.map((c) => check(c.id, c === usedUp ? 0 : 5000)) });
mocks.transport = server.transport;

/** The server's answer for a card changes, as when someone edits it on another phone. */
const change = (id: string, fields: Partial<CardView>) => {
  const at = server.cards.findIndex((c) => c.id === id);
  server.cards[at] = { ...server.cards[at]!, ...fields };
};

beforeAll(async () => {
  // This phone's copy, stored by the app from before `noExpiry` existed, and no way to reach the server.
  const snapshot = await server.transport.getSnapshot();
  const old = { ...snapshot, cards: snapshot.cards.map(({ noExpiry: _, ...rest }) => rest as CardView) };
  const db = await openTallyDb();
  await db.put("snapshot", old, SNAPSHOT_KEY);
  await db.put("meta", { userId: ANN.id, lastSyncedAt: "2026-10-01T00:00:00.000Z" }, META_KEY);
  db.close();
  server.fail("network");
  startLocal();
  startSync(ANN.id);
});

const show = (page: React.ReactNode) => render(<OverlayProvider>{page}</OverlayProvider>);

test("Home gathers the unknowns in one closed line, from an old copy with no connection, and drops it once each is answered", async () => {
  show(<HomePage />);
  const line = (await screen.findByText("Expiry not recorded")).closest("details")!;
  expect(line.open).toBe(false);
  expect(within(line.querySelector("summary")!).getByText("2 cards")).toBeTruthy();
  await userEvent.click(line.querySelector("summary")!);
  expect(line.open).toBe(true);
  const rows = within(within(line).getByRole("list", { name: "Expiry not recorded" })).getAllByRole("link");
  expect(rows.map((row) => row.getAttribute("href"))).toEqual([`/cards/${coles.id}`, `/cards/${myer.id}`]);

  server.fail("ok");
  change(coles.id, { noExpiry: true });
  await act(() => syncNow());
  expect(within(line.querySelector("summary")!).getByText("1 card")).toBeTruthy();
  change(myer.id, { expiresOn: "2099-03-12" });
  await act(() => syncNow());
  expect(screen.queryByText("Expiry not recorded")).toBeNull();
});

test("Edit doesn't undo an expiry someone else recorded while the form was open", async () => {
  change(myer.id, { expiresOn: null, noExpiry: false });
  await act(() => syncNow());
  mocks.cardId = myer.id;
  show(<EditCardPage />);
  expect((await screen.findByRole("radio", { name: "Not sure" })).getAttribute("aria-checked")).toBe("true");
  change(myer.id, { expiresOn: "2099-03-12" });
  await act(() => syncNow());
  await userEvent.type(screen.getByLabelText("Label"), "From Mum");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(mocks.patches).toEqual([{ label: "From Mum" }]));
});

test("adding asks: nothing is chosen, saving says so beside the question, and focus goes to it", async () => {
  const saved: unknown[] = [];
  show(
    <CardForm
      mode="add"
      initial={{ ...emptyValues(WALLET_ID), merchant: "Kmart", balance: "20" }}
      wallets={[]}
      merchants={[]}
      online
      submitLabel="Save card"
      onSubmit={async (values) => {
        const result = toNewCard(values);
        if (!result.ok) return { errors: result.errors };
        saved.push(result.input);
        return undefined;
      }}
    />
  );
  const user = userEvent.setup();
  const group = screen.getByRole("radiogroup", { name: "Expiry" });
  const choices = within(group).getAllByRole("radio");
  expect(choices.map((c) => [c.textContent, c.getAttribute("aria-checked")])).toEqual([
    ["Has a date", "false"],
    ["No expiry", "false"],
    ["Not sure", "false"],
  ]);
  expect(group.getAttribute("aria-required")).toBe("true");

  await user.click(screen.getByRole("button", { name: "Save card" }));
  expect(saved).toEqual([]);
  expect(document.activeElement).toBe(choices[0]);
  expect(group.getAttribute("aria-invalid")).toBe("true");
  const error = screen.getByText(/^Choose one/);
  expect(
    group
      .getAttribute("aria-describedby")!
      .split(" ")
      .some((id) => document.getElementById(id)?.contains(error))
  ).toBe(true);

  // Answering clears the error; a date still has to be given.
  await user.click(choices[0]!);
  expect(screen.queryByText(/^Choose one/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save card" }));
  expect(saved).toEqual([]);
  expect(document.activeElement).toBe(screen.getByLabelText(/^Expiry date/));

  await user.click(choices[2]!);
  expect(screen.queryByLabelText(/^Expiry date/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Save card" }));
  expect(saved).toEqual([expect.objectContaining({ expiresOn: null, noExpiry: false })]);
});
