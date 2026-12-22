// A save whose reply is lost (docs/spec.md §3.4): the server has the change
// but the phone doesn't know, so a later save from the same form must send
// that field again, even back at its original value. The real edit page over
// a fake IndexedDB; only the server, the route's params and navigation are faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, card, check, fakeServer } from "../client/fakes";

const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, cardId: "", patches: [] as unknown[], loseReply: false }));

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
    if (mocks.loseReply) throw new TypeError("Failed to fetch");
  },
}));
vi.mock("../../src/routes/cards/edit/route", () => ({ Route: { useParams: () => ({ id: mocks.cardId }) } }));
vi.mock("@tanstack/react-router", async (original) => ({ ...(await original<object>()), useNavigate: () => async () => {} }));

const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { EditCardPage } = await import("../../src/routes/cards/edit/page");

const myer = card("Myer", { label: "Old" });
const server = fakeServer({ cards: [myer], entries: [check(myer.id, 5000)] });
mocks.transport = server.transport;
mocks.cardId = myer.id;
startLocal();
startSync(ANN.id);

beforeEach(async () => {
  mocks.patches.length = 0;
  render(
    <OverlayProvider>
      <EditCardPage />
    </OverlayProvider>
  );
  await screen.findByLabelText("Label");
});
afterEach(async () => {
  mocks.loseReply = false;
  vi.restoreAllMocks();
  // A saved edit goes on to sync. Left running, that would notice the next test's lost network first.
  await act(() => syncNow());
});

async function saveLabel(label: string) {
  const field = screen.getByLabelText("Label");
  await userEvent.clear(field);
  await userEvent.type(field, label);
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
}

test("after a lost reply, changing the label back and saving sends the old label, and nothing never attempted", async () => {
  mocks.loseReply = true;
  await saveLabel("New");
  await screen.findByText(/Can't reach Tally/);
  mocks.loseReply = false;
  await saveLabel("Old");
  await waitFor(() => expect(mocks.patches).toEqual([{ label: "New" }, { label: "Old" }]));
});

test("a save refused before anything was sent isn't an attempt", async () => {
  // The network goes as Save is tapped, before the page has heard.
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  await saveLabel("New");
  await screen.findByText(/You're offline/);
  onLine.mockReturnValue(true);
  await saveLabel("Old");
  await waitFor(() => expect(screen.queryByText(/You're offline/)).toBeNull());
  expect(mocks.patches).toEqual([]);
});

// Last: it leaves the phone's copy with their label.
test("a label someone else has set since a failed save is left alone when yours goes back", async () => {
  mocks.loseReply = true;
  await saveLabel("New");
  await screen.findByText(/Can't reach Tally/);
  mocks.loseReply = false;
  // Yours never arrived, and this phone hasn't heard of theirs yet.
  server.cards[0] = { ...myer, label: "Theirs" };
  const pulls = server.pulls();
  await saveLabel("Old");
  await waitFor(() => expect(screen.queryByText(/Can't reach Tally/)).toBeNull());
  await waitFor(() => expect(server.pulls()).toBeGreaterThanOrEqual(pulls + 2));
  expect(mocks.patches).toEqual([{ label: "New" }]);
});
