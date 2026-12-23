// Settings › People and backups (docs/spec.md §3.8): each thing it can say, and who sees
// it. The real page over a fake IndexedDB; only the server is faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { ANN, fakeServer } from "../client/fakes";

type Answer = { finishedAt: string; missingPhotos: number } | null;
const mocks = vi.hoisted(() => ({ transport: undefined as Transport | undefined, asked: 0, answer: undefined as (() => Promise<Answer>) | undefined }));

vi.mock("../../src/client/transport", () => ({
  serverTransport: { postEntries: (batch: never) => mocks.transport!.postEntries(batch), getSnapshot: () => mocks.transport!.getSnapshot() },
}));
vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: { user: ANN }, isPending: false, error: null }) }) }));
vi.mock("../../src/server/fns/backups", () => ({
  getLastBackup: () => {
    mocks.asked++;
    return mocks.answer!();
  },
}));
vi.mock("../../src/server/fns/invites", () => ({ listPeople: async () => [], listInvites: async () => [] }));
vi.mock("../../src/server/fns/account", () => ({ listPasskeys: async () => [] }));
vi.mock("../../src/server/fns/wallets", () => ({ listDeletedWallets: async () => [] }));

const server = fakeServer({ cards: [] });
mocks.transport = server.transport;
const { startLocal, startSync, syncNow } = await import("../../src/client/data");
const { ServerPage } = await import("../../src/routes/settings/server/page");
const { SettingsPage } = await import("../../src/routes/settings/page");
const { Backups } = await import("../../src/routes/settings/components/Backups");
const { writeAccess } = await import("../../src/client/access");

const INTRO = "This shows when Tally's backup command last finished. Tally can't tell whether the file was kept.";
const show = (Page = ServerPage) =>
  render(
    <OverlayProvider>
      <Page />
    </OverlayProvider>
  );
const section = () => within(screen.getByRole("region", { name: "Backups" }));

beforeAll(async () => {
  startLocal();
  startSync(ANN.id);
  await act(() => syncNow());
});
beforeEach(() => {
  mocks.asked = 0;
  mocks.answer = async () => null;
});
afterEach(cleanup);

// Midday, so that no time zone puts it on another day.
const at = new Date(2027, 2, 12, 12).toISOString();
test.each<[string, () => Promise<Answer>, string]>([
  ["made", async () => ({ finishedAt: at, missingPhotos: 0 }), "Last backup12 Mar 2027"],
  ["made, one photo missing", async () => ({ finishedAt: at, missingPhotos: 1 }), "Last backup12 Mar 20271 photo was missing from it."],
  ["made, photos missing", async () => ({ finishedAt: at, missingPhotos: 2 }), "Last backup12 Mar 20272 photos were missing from it."],
  [
    "none recorded",
    async () => null,
    "Last backupNone recorded with this data. Backups made by an older version of Tally, or without the backup command, don't show here.",
  ],
  ["no answer yet", () => new Promise(() => {}), "Last backupLoading…"],
  ["failed", () => Promise.reject(new Error("Something went wrong. Try again.")), "Last backupSomething went wrong. Try again."],
])("the admin, %s", async (_state, answer, words) => {
  mocks.answer = answer;
  show();
  expect(await section().findByText(words.slice("Last backup".length).split(/(?<=2027)/)[0]!)).toBeTruthy();
  expect(screen.getByRole("region", { name: "Backups" }).textContent).toBe(`Backups${INTRO}${words}`);
  // Straight after People.
  const titles = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
  expect(titles[titles.indexOf("People") + 1]).toBe("Backups");
});

test("a member is offered no such page, sees nothing on it, and their phone asks for nothing", async () => {
  server.as({ ...ANN, isAdmin: false });
  await act(() => syncNow());
  const { unmount } = show(SettingsPage);
  expect(await screen.findByRole("heading", { name: "Wallets" })).toBeTruthy();
  expect(screen.queryByText(/backup/i)).toBeNull();
  unmount();
  show();
  expect(await screen.findByRole("heading", { name: "Only the admin sees this" })).toBeTruthy();
  expect(screen.queryByRole("region")).toBeNull();
  expect(mocks.asked).toBe(0);
});

test.each([
  ["offline", { online: false }, "Needs a connection."],
  ["signed out", { online: true, error: "signed-out" }, "Sign in to make changes."],
])("%s: why it can't say, and nothing is asked", (_state, state, reason) => {
  render(<Backups access={writeAccess({ hasCopy: true, ...state })} />);
  expect(section().getByText(reason)).toBeTruthy();
  expect(mocks.asked).toBe(0);
});
