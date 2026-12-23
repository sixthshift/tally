// What someone reads when the server answers "Not found" (docs/spec.md §7.2).
// It never says what has gone, so the words come from what they were doing.
// Only the server and the passkey prompt are faked.
import "fake-indexeddb/auto";
import { OverlayProvider, toastStore } from "@sixthshift/design-system/overlay";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { writeAccess } from "../../src/client/access";
import type { CardWithBalance } from "../../src/domain/card";
import type { WalletView } from "../../src/domain/wallet";
import { ForbiddenError, NotFoundError } from "../../src/server/core/errors";
import { card, WALLET_ID } from "../client/fakes";

type Passkey = { id: string; name: string; createdAt: string };
const mocks = vi.hoisted(() => ({
  passkeys: [] as { id: string; name: string; createdAt: string }[],
  /** The server does it, but its answer never arrives. */
  loseReply: false,
  /** What every other call here is refused with. */
  refuse: undefined as (() => Error) | undefined,
}));
const refused = async () => {
  throw mocks.refuse!();
};

vi.mock("better-auth/react", () => ({ createAuthClient: () => ({ useSession: () => ({ data: null, isPending: false, error: null }) }) }));
vi.mock("@simplewebauthn/browser", () => ({ startAuthentication: async () => ({}) }));
vi.mock("../../src/server/fns/account", () => ({
  listPasskeys: async () => [...mocks.passkeys],
  beginPasskeyCheck: async () => ({}),
  deletePasskey: async ({ data }: { data: { passkeyId: string } }) => {
    if (mocks.refuse) throw mocks.refuse();
    if (!mocks.passkeys.some((one) => one.id === data.passkeyId)) throw new NotFoundError();
    mocks.passkeys = mocks.passkeys.filter((one) => one.id !== data.passkeyId);
    if (mocks.loseReply) throw new TypeError("Load failed");
    return { ok: true };
  },
  renamePasskey: async ({ data }: { data: { passkeyId: string } }) => {
    if (!mocks.passkeys.some((one) => one.id === data.passkeyId)) throw new NotFoundError();
    return { ok: true };
  },
}));
vi.mock("../../src/server/fns/reveal", () => ({ beginReveal: async () => ({}), revealPin: () => refused() }));
vi.mock("../../src/server/fns/cards", () => ({ moveCard: () => refused(), deleteCard: () => refused() }));

const { usePinReveal } = await import("../../src/client/cards");
const { problemText } = await import("../../src/client/problem");
const { Devices } = await import("../../src/routes/settings/components/Devices");
const { PinRow } = await import("../../src/routes/cards/card/components/PinRow");
const { DeleteCardModal, MoveCardModal } = await import("../../src/routes/cards/card/components/ManageModals");
const { savePhotos } = await import("../../src/routes/cards/components/savePhotos");

const CARD_GONE = "That card isn't here any more. It may have been deleted, or moved out of your wallets.";
const NO_ANSWER = "Can't reach Tally. Check your connection, then try again.";
const access = writeAccess({ hasCopy: true, online: true });
const myer: CardWithBalance = { ...card("Myer"), balanceCents: 5000, status: "active", daysToExpiry: null } as CardWithBalance;
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  for (const { id } of toastStore.snapshot()) toastStore.remove(id);
  Object.assign(mocks, { passkeys: [], loseReply: false, refuse: undefined });
});
afterEach(() => vi.unstubAllGlobals());

test("with nothing to go on, it names nothing", () => {
  expect(problemText(new NotFoundError())).toBe("That isn't here any more. It may have been changed or removed.");
});

test("a call the server's version of Tally doesn't have says the versions differ", () => {
  expect(problemText(new Error("Server function info not found for 4f1c0e5a9b"))).toBe(
    "This device and the server have different versions of Tally. Open Tally again."
  );
});

describe("a passkey", () => {
  const GONE = "That passkey has already been removed.";
  const passkey = (name: string): Passkey => ({ id: name.toLowerCase(), name, createdAt: "2026-10-01T00:00:00.000Z" });
  const show = async (...names: string[]) => {
    mocks.passkeys = names.map(passkey);
    render(
      <OverlayProvider>
        <Devices access={access} />
      </OverlayProvider>
    );
    await screen.findByText("Laptop");
  };
  const removeLaptop = () => userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remove passkey" }));

  test("removed with its reply lost: trying again says it's done, and the list catches up", async () => {
    await show("Phone", "Laptop");
    await userEvent.click(button("Remove passkey Laptop"));
    mocks.loseReply = true;
    await removeLaptop();
    expect(await screen.findByText(NO_ANSWER)).toBeTruthy();
    expect(screen.getByText("Laptop")).toBeTruthy();

    await removeLaptop();
    expect((await screen.findByRole("alert")).textContent).toBe(GONE);
    await waitFor(() => expect(screen.queryByText("Laptop")).toBeNull());
    // The words outlast the row.
    expect(screen.getByRole("alert").textContent).toBe(GONE);
    expect(screen.getByText(/Your only passkey, so it can't be removed/)).toBeTruthy();
  });

  test("any other refusal keeps its own words, and the passkey stays in the list", async () => {
    await show("Phone", "Laptop");
    mocks.refuse = () => new ForbiddenError("That passkey check didn't work. Try again.");
    await userEvent.click(button("Remove passkey Laptop"));
    await removeLaptop();
    expect((await screen.findByRole("alert")).textContent).toBe("That passkey check didn't work. Try again.");
    expect(screen.getByText("Laptop")).toBeTruthy();
  });

  test("renamed after it was removed elsewhere: says so, and the list catches up", async () => {
    await show("Phone", "Laptop");
    mocks.passkeys = [passkey("Phone")];
    await userEvent.click(button("Rename passkey name: Laptop"));
    await userEvent.type(screen.getByLabelText("Passkey name"), " 2");
    await userEvent.click(button("Save"));
    expect(await screen.findByText(GONE)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Laptop")).toBeNull());
    expect(screen.queryByLabelText("Passkey name")).toBeNull();
    expect(screen.getByText(GONE)).toBeTruthy();
  });
});

test("a PIN someone has just removed: the words are about the PIN", async () => {
  mocks.refuse = () => new NotFoundError();
  function Pin() {
    return <PinRow pin={usePinReveal(myer.id)} access={access} />;
  }
  render(<Pin />);
  await userEvent.click(button("Reveal PIN"));
  expect(await screen.findByText("That PIN isn't here any more. It may have been removed, or the card deleted or moved.")).toBeTruthy();
});

test("a card moved to a wallet that has just been deleted: it could be either that has gone", async () => {
  mocks.refuse = () => new NotFoundError();
  const wallet = (id: string, name: string): WalletView => ({ id, name, role: "owner", members: [], createdAt: "2026-10-01" });
  render(<MoveCardModal card={myer} wallets={[wallet(WALLET_ID, "Home"), wallet("work", "Work")]} onClose={() => {}} onMoved={() => {}} />);
  await userEvent.click(button("Move to Work"));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "The card or that wallet isn't here any more. One of them may have been deleted, or you may have lost access."
  );
});

test("a card deleted after it has gone is still called a card", async () => {
  mocks.refuse = () => new NotFoundError();
  render(<DeleteCardModal card={myer} onClose={() => {}} onDeleted={() => {}} />);
  await userEvent.click(button("Delete Myer"));
  expect((await screen.findByRole("alert")).textContent).toBe(CARD_GONE);
});

describe("photos", () => {
  const answer = (respond: () => Response) => vi.stubGlobal("fetch", async () => respond());
  const notFound = () => Response.json({ message: "Not found" }, { status: 404 });

  test("removing one that someone has just replaced says it had gone, and to look again", async () => {
    answer(notFound);
    expect(await savePhotos(myer.id, { remove: ["old"], add: {} })).toBe(
      "The photo you removed had already gone. It may have been replaced, so check the card."
    );
  });

  test("adding one to a card that has gone still says so", async () => {
    answer(notFound);
    expect(await savePhotos(myer.id, { remove: [], add: { front: new File(["x"], "x.jpg") } })).toBe(`The front photo wasn't saved: ${CARD_GONE}`);
  });

  test("any other refusal keeps its own words", async () => {
    answer(() => Response.json({ message: "Sign in to continue" }, { status: 401 }));
    expect(await savePhotos(myer.id, { remove: ["old"], add: {} })).toBe("Sign in to continue");
  });
});
