// Settings › Wallets and People (docs/spec.md §3.7, §3.8): what a wallet's
// panel offers each person, and where focus goes when the panel does. Only the
// server is faked.
import "fake-indexeddb/auto";
import { OverlayProvider, toastStore } from "@sixthshift/design-system/overlay";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { writeAccess } from "../../src/client/access";
import type { WalletView } from "../../src/domain/wallet";
import { ForbiddenError, NotFoundError } from "../../src/server/core/errors";
import { ANN, BOB, WALLET_ID } from "../client/fakes";

const mocks = vi.hoisted(() => ({ revokeFails: false, noInvites: false, refuse: undefined as (() => Error) | undefined }));
/** What each wallet action does here: nothing, or the refusal a test asks for. */
const act = async () => {
  if (mocks.refuse) throw mocks.refuse();
  return { ok: true };
};

const soon = () => new Date(Date.now() + 3_600_000).toISOString();

vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: null, isPending: false, error: null }) }) }));
vi.mock("../../src/server/fns/invites", () => ({
  listInvites: async () => (mocks.noInvites ? [] : [{ id: "one", createdByName: "Ann", expiresAt: soon() }]),
  revokeInvite: async () => {
    if (mocks.revokeFails) throw new TypeError("Failed to fetch");
    await act();
  },
  createInvite: async () => ({ ...(await act()), url: "http://localhost:9977/invite/tok", expiresAt: soon() }),
  listPeople: async () => [ANN, BOB].map((person) => ({ ...person, createdAt: "2026-10-01T00:00:00.000Z" })),
}));
vi.mock("../../src/server/fns/wallets", () => ({
  listDeletedWallets: async () => [],
  deleteWallet: () => act(),
  leaveWallet: () => act(),
  renameWallet: () => act(),
  removeMember: () => act(),
  setRole: () => act(),
}));

const { Wallets } = await import("../../src/routes/settings/components/Wallets");
const { People } = await import("../../src/routes/settings/components/People");

type Role = "owner" | "member";
/** Ann's wallet, with her role, and Bob's if he is in it. */
const wallet = (role: Role, bob?: Role): WalletView => ({
  id: WALLET_ID,
  name: "Home",
  role,
  members: [{ userId: ANN.id, name: "Ann", role }, ...(bob === undefined ? [] : [{ userId: BOB.id, name: "Bob", role: bob }])],
  createdAt: "2026-10-01",
});
const access = writeAccess({ hasCopy: true, online: true });
const page = (wallets: WalletView[]) => (
  <OverlayProvider>
    <Wallets wallets={wallets} meId={ANN.id} access={access} />
  </OverlayProvider>
);
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const PROMOTE = "To leave, make someone else an owner first.";
const INTRO = /^Everyone in a wallet sees all its cards/;

/** At once, without their way out. */
const clearToasts = () => {
  for (const { id } of toastStore.snapshot()) toastStore.remove(id);
};

beforeEach(() => {
  clearToasts();
  mocks.revokeFails = false;
  mocks.noInvites = false;
  mocks.refuse = undefined;
  window.location.hash = "";
});

test.each([
  ["the only owner, alone", wallet("owner"), { leave: false, promote: false, rename: true, people: "Just you" }],
  ["the only owner, with a member", wallet("owner", "member"), { leave: false, promote: true, rename: true, people: "You and 1 other" }],
  ["one of two owners", wallet("owner", "owner"), { leave: true, promote: false, rename: true, people: "You and 1 other" }],
  ["a plain member", wallet("member", "owner"), { leave: true, promote: false, rename: false, people: "You and 1 other" }],
])("%s: the name once, and Leave only where the server allows it", (_who, mine, offered) => {
  render(page([mine]));
  const panel = screen.getByRole("article", { name: "Home" });
  expect(within(panel).getAllByText("Home")).toEqual([within(panel).getByRole("heading", { name: "Home" })]);
  expect(within(panel).getByText(offered.people)).toBeTruthy();
  expect(button("Leave wallet") !== null).toBe(offered.leave);
  expect(screen.queryByText(PROMOTE) !== null).toBe(offered.promote);
  expect(button(/^Rename/) !== null).toBe(offered.rename);
  expect(button("Delete wallet") !== null).toBe(offered.rename);
});

test.each([
  ["Delete wallet", "Delete Home"],
  ["Leave wallet", "Leave wallet"],
])("after %s, focus goes to the first line of Wallets once the panel has gone", async (open, confirm) => {
  const { rerender } = render(page([wallet("owner", "owner")]));
  await userEvent.click(button(open)!);
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: confirm }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  rerender(page([]));
  await waitFor(() => expect(document.activeElement?.textContent).toMatch(INTRO));
});

describe("refused, because the wallet has gone or you have been removed", () => {
  const TITLE = "That wasn't done";
  const BODY = "Someone else has changed this wallet, or removed you from it.";
  const confirming = async (name: string) => userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));
  const ACTIONS: [string, () => Promise<void>][] = [
    [
      "Rename",
      async () => {
        await userEvent.click(button(/^Rename/)!);
        await userEvent.click(button("Save")!);
      },
    ],
    ["Invite someone", () => userEvent.click(button("Invite someone")!)],
    ["Revoke", async () => userEvent.click(await screen.findByRole("button", { name: "Revoke" }))],
    ["Make member", () => userEvent.click(button("Make member")!)],
    ["Remove", () => userEvent.click(button("Remove Bob from Home")!).then(() => confirming("Remove Bob"))],
    ["Leave wallet", () => userEvent.click(button("Leave wallet")!).then(() => confirming("Leave wallet"))],
    ["Delete wallet", () => userEvent.click(button("Delete wallet")!).then(() => confirming("Delete Home"))],
  ];

  test.each(ACTIONS)("%s: a message that outlasts the panel, and nothing about a card", async (_name, act) => {
    mocks.refuse = () => new NotFoundError();
    const { rerender } = render(page([wallet("owner", "owner")]));
    await act();
    expect(await screen.findByText(TITLE)).toBeTruthy();
    rerender(page([]));
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(screen.getByText(BODY)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/card isn't here|Not found|Home deleted|already gone/)).toBeNull();
  });

  test.each(ACTIONS)("%s: any other refusal, and no answer, keep their own words", async (_name, act) => {
    for (const [refusal, words] of [
      [new ForbiddenError("Only a wallet owner can do that"), "Only a wallet owner can do that"],
      [new TypeError("Load failed"), "Can't reach Tally. Check your connection, then try again."],
    ] as const) {
      mocks.refuse = () => refusal;
      const { unmount } = render(page([wallet("owner", "owner")]));
      await act();
      expect(await screen.findByText(words)).toBeTruthy();
      expect(screen.queryByText(TITLE)).toBeNull();
      unmount();
      clearToasts();
    }
  });
});

test("someone already typing a new wallet's name isn't interrupted when the old panel goes", async () => {
  const { rerender } = render(page([wallet("owner", "owner")]));
  await userEvent.click(button("Delete wallet")!);
  await userEvent.click(button("Delete Home")!);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await userEvent.type(screen.getByLabelText("New wallet"), "Wo");
  rerender(page([]));
  expect(document.activeElement).toBe(screen.getByLabelText("New wallet"));
});

test("arriving from Go to wallets puts focus on the section's first line; arriving otherwise doesn't", () => {
  render(page([])).unmount();
  expect(document.activeElement).toBe(document.body);
  window.location.hash = "#wallets";
  render(page([]));
  expect(document.activeElement?.textContent).toMatch(INTRO);
});

test("Revoke is answered in its own word, whether or not it works", async () => {
  render(page([wallet("owner")]));
  await userEvent.click(await screen.findByRole("button", { name: "Revoke" }));
  expect(await screen.findByText("Invite revoked")).toBeTruthy();
  mocks.revokeFails = true;
  await userEvent.click(button("Revoke")!);
  expect(await screen.findByText("Couldn't revoke the invite")).toBeTruthy();
});

test("removing someone says unused invites stop working, and takes them and a link on screen away", async () => {
  render(page([wallet("owner", "member")]));
  await userEvent.click(button("Invite someone")!);
  await screen.findByLabelText("Invite link");
  await screen.findByRole("button", { name: "Revoke" });
  const remove = async () => {
    await userEvent.click(button("Remove Bob from Home")!);
    expect(within(screen.getByRole("dialog")).getByText("Invites to Home not used yet will stop working.")).toBeTruthy();
    await userEvent.click(button("Remove Bob")!);
  };
  // Not done, as far as anyone knows: the link stays.
  mocks.refuse = () => new TypeError("Load failed");
  await remove();
  await screen.findByText("Can't reach Tally. Check your connection, then try again.");
  await userEvent.click(button("Cancel")!);
  expect(screen.getByLabelText("Invite link")).toBeTruthy();

  mocks.refuse = undefined;
  mocks.noInvites = true;
  await remove();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.queryByLabelText("Invite link")).toBeNull();
  expect(button("Revoke")).toBeNull();
});

test("the admin makes device links for other people here, and their own under Add a device", async () => {
  render(<People meId={ANN.id} access={access} />);
  expect(await screen.findByRole("button", { name: "Device link for Bob" })).toBeTruthy();
  expect(button("Device link for Ann")).toBeNull();
});
