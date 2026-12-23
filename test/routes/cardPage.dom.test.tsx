// The card page's own wiring of the spend sheet (src/routes/cards/card/page.tsx
// and its useEntrySheet): the real page, the real data layer over a fake
// IndexedDB, and only the server, the route's params and navigation faked.
// The review's 06-robust.mjs logged two spends from one double tap on Save.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, BOB, card, check, fakeServer, refuseStorageWrites } from "../client/fakes";

const myer = card("Myer");
const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, cardId: "" }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: {
    postEntries: (entries: never) => mocks.transport!.postEntries(entries),
    getSnapshot: () => mocks.transport!.getSnapshot(),
  },
}));
vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signOut: async () => {}, useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }),
}));
vi.mock("../../src/routes/cards/card/route", () => ({ Route: { useParams: () => ({ id: mocks.cardId }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
mocks.transport = server.transport;
mocks.cardId = myer.id;

const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { CardPage } = await import("../../src/routes/cards/card/page");

test("two taps on Save in the same moment log one spend, not two", async () => {
  startLocal();
  startSync(ANN.id);
  render(
    <OverlayProvider>
      <CardPage />
    </OverlayProvider>
  );
  const user = userEvent.setup();
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$50.00"));
  await user.click(screen.getAllByRole("button", { name: "Log spend" })[0]!);
  await user.click(screen.getByRole("button", { name: "5", exact: true } as never));
  const save = screen.getByRole("button", { name: "Save" });
  // Both clicks land before React draws again, as a bouncy double tap can.
  act(() => {
    save.click();
    save.click();
  });
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$45.00"));
  await act(() => syncNow());
  await waitFor(() => expect(server.entries.filter((e) => e.kind === "spend")).toHaveLength(1));
  expect(screen.getByTestId("balance").textContent).toContain("$45.00");
});

test("Undo in History voids an entry; a balance check asks first", async () => {
  render(
    <OverlayProvider>
      <CardPage />
    </OverlayProvider>
  );
  const user = userEvent.setup();
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$45.00"));
  // The $5 spend from the test above.
  await user.click(screen.getByRole("button", { name: "Undo spend of −$5.00" }));
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$50.00"));
  expect(screen.getByText(/Undone by You/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Undo spend of −$5.00" })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Undo starting balance of $50.00" }));
  const dialog = await screen.findByRole("dialog", { name: "Undo the starting balance?" });
  expect(dialog.textContent).toContain("There's no other check to work from. The card will show $0.00 in the archive until someone records one.");
  expect(screen.getByTestId("balance").textContent).toContain("$50.00");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(screen.getByTestId("balance").textContent).toContain("$50.00");

  await user.click(screen.getByRole("button", { name: "Undo starting balance of $50.00" }));
  await user.click(await screen.findByRole("button", { name: "Undo starting balance" }));
  expect(await screen.findByText("Starting balance undone")).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$0.00"));
  await act(() => syncNow());
  await waitFor(() => expect(server.entries.filter((e) => e.kind === "void")).toHaveLength(2));
});

test("when the phone can't store them, a spend and its undo each say so, and one Save is one spend", async () => {
  const coles = card("Coles");
  server.cards.push(coles);
  server.entries.push(check(coles.id, 5000));
  await act(() => syncNow());
  mocks.cardId = coles.id;
  server.fail("network");
  const refusing = refuseStorageWrites();
  render(
    <OverlayProvider>
      <CardPage />
    </OverlayProvider>
  );
  const user = userEvent.setup();
  await user.click(screen.getAllByRole("button", { name: "Log spend" })[0]!);
  await user.click(screen.getByRole("button", { name: "5", exact: true } as never));
  await user.click(screen.getByRole("button", { name: "Save" }));

  const warning = "Not saved on this device yet. Keep Tally open until it sends.";
  const toast = (await screen.findByText(warning)).closest<HTMLElement>("[role=status]")!;
  expect(within(toast).getByText("−$5.00 · $45.00 left")).toBeTruthy();
  expect(screen.queryByText(/Try again/)).toBeNull();
  await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).toBeNull());
  expect(screen.getByTestId("balance").textContent).toContain("$45.00");

  await user.click(within(toast).getByRole("button", { name: "Undo" }));
  const undone = (await screen.findByText("Spend undone · $50.00 left")).closest<HTMLElement>("[role=status]")!;
  expect(within(undone).getByText(warning)).toBeTruthy();

  server.fail("ok");
  await act(() => syncNow());
  expect(server.entries.filter((e) => e.cardId === coles.id).map((e) => e.kind)).toEqual(["check", "spend", "void"]);
  refusing.mockRestore();
});

/** A card at $50.00 with a $12.40 spend, on its page: Tally expects $37.60. */
async function openSpentCard(merchant: string, overrides: Parameters<typeof card>[1] = {}) {
  const made = card(merchant, overrides);
  const start = check(made.id, 5000);
  const spent = { ...check(made.id, 1240), kind: "spend" as const, occurredAt: "2026-10-02T00:00:00.000Z" };
  server.cards.push(made);
  server.entries.push(start, spent);
  await act(() => syncNow());
  mocks.cardId = made.id;
  render(
    <OverlayProvider>
      <CardPage />
    </OverlayProvider>
  );
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$37.60"));
  return { id: made.id, start, spent, user: userEvent.setup() };
}

async function recordCheck(user: ReturnType<typeof userEvent.setup>, digits: string) {
  await user.click(screen.getAllByRole("button", { name: "Check balance" })[0]!);
  for (const key of digits) await user.click(screen.getByRole("button", { name: key }));
  await user.click(screen.getByRole("button", { name: "Save" }));
}

const message = async (title: string) => (await screen.findByText(title)).closest<HTMLElement>("[role=status]")!;

test("a check says what it found, and a late spend changes the row, the balance after Undo, and nothing else", async () => {
  const { id, user } = await openSpentCard("Kmart");
  await recordCheck(user, "25");
  const shown = await message("Balance set to $25.00");
  expect(shown.textContent).toContain("$12.60 less than expected. That's counted now, so there's nothing more to log.");
  expect(screen.getByText("$12.60 less than expected · already counted")).toBeTruthy();
  await act(() => syncNow());

  // The forgotten spend was waiting on Bob's phone, dated before the check.
  server.entries.push({ ...check(id, 1260, BOB), kind: "spend", occurredAt: "2026-10-03T00:00:00.000Z" });
  await act(() => syncNow());
  await waitFor(() => expect(screen.queryByText(/already counted/)).toBeNull());
  expect(screen.getByTestId("balance").textContent).toContain("$25.00");

  // Undo now leaves what every spend adds up to, not what this phone knew when it checked.
  await user.click(within(shown).getByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Balance check undone · $25.00 left")).toBeTruthy();
  expect(screen.getByTestId("balance").textContent).toContain("$25.00");
});

test("a check that finds more, the same, or has nothing to compare with", async () => {
  const { user } = await openSpentCard("Rebel");
  await recordCheck(user, "20");
  await message("Balance set to $20.00");
  await recordCheck(user, "40");
  expect((await message("Balance set to $40.00")).textContent).toContain("$20.00 more than expected. That's counted now, so there's nothing more to log.");
  await recordCheck(user, "40");
  await waitFor(() => expect(screen.getByText("Just what Tally expected.")).toBeTruthy());

  // Undo every check: the next one has nothing to compare with, and is still a balance check.
  for (const name of [/^Undo balance check of/, /^Undo balance check of/, /^Undo balance check of/, /^Undo starting balance of/]) {
    await user.click(screen.getAllByRole("button", { name })[0]!);
    await user.click(await screen.findByRole("button", { name: /^Undo (balance check|starting balance)$/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
  await recordCheck(user, "30");
  expect((await message("Balance set to $30.00")).textContent).toBe("Balance set to $30.00Undo");
  expect(screen.getByRole("button", { name: "Undo balance check of $30.00" })).toBeTruthy();
  expect(screen.queryByText(/already counted/)).toBeNull();
});

test("undoing a check says the balance that results, and keeps up with a sync while it asks", async () => {
  const { id, user } = await openSpentCard("Target");
  await recordCheck(user, "25");
  await act(() => syncNow());

  // A later check decides the balance, so undoing the first one doesn't move it.
  await user.click(screen.getByRole("button", { name: "Undo starting balance of $50.00" }));
  let dialog = await screen.findByRole("dialog", { name: "Undo the starting balance?" });
  expect(dialog.textContent).toContain("The balance will be $25.00.");
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

  await user.click(screen.getByRole("button", { name: "Undo balance check of $25.00" }));
  dialog = await screen.findByRole("dialog", { name: "Undo this balance check?" });
  expect(dialog.textContent).toContain("The balance will be $37.60.");
  server.entries.push({ ...check(id, 760, BOB), kind: "spend", occurredAt: "2026-10-03T00:00:00.000Z" });
  await act(() => syncNow());
  await waitFor(() => expect(dialog.textContent).toContain("The balance will be $30.00."));
  await user.click(within(dialog).getByRole("button", { name: "Undo balance check" }));
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$30.00"));
});

test("an expired card is in the archive whatever its balance, so undoing its only check doesn't say a new one brings it back", async () => {
  const { user } = await openSpentCard("Borders", { expiresOn: "2026-01-01" });
  await user.click(screen.getByRole("button", { name: "Undo starting balance of $50.00" }));
  const dialog = await screen.findByRole("dialog", { name: "Undo the starting balance?" });
  expect(dialog.textContent).toContain("There's no other check to work from. The card will show $0.00 until someone records one.");
});

test("a check the phone couldn't store warns first, then says what it found", async () => {
  const { user } = await openSpentCard("Bunnings");
  server.fail("network");
  const refusing = refuseStorageWrites();
  await recordCheck(user, "25");
  expect((await message("Balance set to $25.00")).textContent).toContain(
    "Not saved on this device yet. Keep Tally open until it sends. $12.60 less than expected. That's counted now, so there's nothing more to log."
  );
  refusing.mockRestore();
  server.fail("ok");
  await act(() => syncNow());
});

test("a card's photos show only when the server would send them", async () => {
  await openSpentCard("Priceline", { photos: [{ id: "p", side: "front" }] });
  const photo = () => screen.queryByRole("img", { name: "Front of the card" });
  expect(photo()).toBeTruthy();
  const signal = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  act(() => void window.dispatchEvent(new Event("offline")));
  expect(screen.getByText("Photos need a connection.")).toBeTruthy();
  expect(photo()).toBeNull();
  signal.mockRestore();
  server.fail("signed-out");
  await act(async () => void window.dispatchEvent(new Event("online")));
  await act(() => syncNow());
  expect(screen.getByText("Photos need you signed in.")).toBeTruthy();
  expect(photo()).toBeNull();
  server.fail("ok");
  await act(() => syncNow());
  expect(photo()).toBeTruthy();
});
