// The retailer-site balance check on the real card page (docs/spec.md §3.4):
// tapping the link copies the number, and coming back opens Check balance.
// Same harness as cardPage.dom.test.tsx: the real page and data layer over a
// fake IndexedDB, with only the server, the route's params and navigation faked.
import "fake-indexeddb/auto";
import { OverlayProvider } from "@sixthshift/design-system/overlay";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Transport } from "../../src/client/sync/port";
import { RETURN_WINDOW_MS } from "../../src/routes/cards/card/components/useBalanceCheckReturn";
import { ANN, card, check, fakeServer } from "../client/fakes";

const myer = card("Myer", { balanceUrl: "https://retail.myergiftcards.com.au/login.aspx" });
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

const { startLocal, startSync } = await import("../../src/client/data");
const { CardPage } = await import("../../src/routes/cards/card/page");

const writeText = vi.fn(async () => {});
Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });

let visibility: DocumentVisibilityState = "visible";
Object.defineProperty(document, "visibilityState", { get: () => visibility, configurable: true });
const setVisibility = (state: DocumentVisibilityState) => {
  visibility = state;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};

afterEach(() => {
  vi.useRealTimers();
  writeText.mockClear();
});

async function openCard() {
  startLocal();
  startSync(ANN.id);
  render(
    <OverlayProvider>
      <CardPage />
    </OverlayProvider>
  );
  await waitFor(() => expect(screen.getByTestId("balance").textContent).toContain("$50.00"));
  const link = screen.getByRole("link", { name: /Check the balance on Myer's site/ });
  // The link itself must not navigate in a test document; the handler is what's under test.
  link.addEventListener("click", (event) => event.preventDefault());
  return link;
}

test("the link copies the number, and coming back opens Check balance", async () => {
  const link = await openCard();
  expect(link.getAttribute("href")).toBe("https://retail.myergiftcards.com.au/login.aspx");
  expect(link.getAttribute("target")).toBe("_blank");

  fireEvent.click(link);
  expect(writeText).toHaveBeenCalledWith("6280001234567890");
  await screen.findByText("Paste it on Myer's page.");
  expect(screen.queryByRole("dialog", { name: "Check balance" })).toBeNull();

  setVisibility("hidden");
  setVisibility("visible");
  expect(await screen.findByRole("dialog", { name: "Check balance" })).toBeTruthy();
});

test("coming back after a long time, or without having tapped the link, opens nothing", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const link = await openCard();

  // Just switching apps, with no tap on the link.
  setVisibility("hidden");
  setVisibility("visible");
  expect(screen.queryByRole("dialog", { name: "Check balance" })).toBeNull();

  fireEvent.click(link);
  setVisibility("hidden");
  vi.setSystemTime(Date.now() + RETURN_WINDOW_MS + 1000);
  setVisibility("visible");
  expect(screen.queryByRole("dialog", { name: "Check balance" })).toBeNull();
});
