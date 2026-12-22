// Offline (docs/spec.md §6): the service worker answers a reload with the
// cached shell, the page draws from the phone's own copy in IndexedDB, a spend
// logged with no signal counts at once, and it reaches the server when the
// signal comes back. It drives the data layer through the e2e-only
// `window.__tally` hook (src/client/data.ts) to look at the phone's copy and
// the server's side by side; e2e/journeys.spec.ts does the same through the UI.
import type { Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

type View = { cards: { id: string; merchant: string; balanceCents: number; number: string | null }[] };
type State = { syncing: boolean; status: string; outbox: { id: string }[]; snapshot?: { me: { name: string }; cards: { id: string }[] }; error?: string };

/** The e2e hook, as the page sees it. */
type Hook = {
  state: () => State;
  view: () => View;
  logEntry: (input: { cardId: string; kind: "spend"; amountCents: number }) => Promise<{ id: string }>;
  syncNow: () => Promise<void>;
  createCard: (input: Record<string, unknown>) => Promise<{ id: string }>;
  serverSnapshot: () => Promise<{ entries: { id: string; amountCents: number }[]; wallets: { id: string }[]; cards: { label: string | null }[] }>;
};

declare global {
  interface Window {
    __tally: Hook;
  }
}

const view = (page: Page) => page.evaluate(() => window.__tally.view());

test.describe("offline", () => {
  // Offline, the browser logs every request it can't make (the session check, for one).
  // The list is wrapped once more: test.use reads a bare array as [value, options].
  test.use({ allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

  test("a card synced online opens offline from the cached shell, takes a spend, and the spend syncs on reconnect", async ({ page, context }) => {
    const { walletId } = await signUp(page, "Olive");

    // A card, made online through the server function, then pulled into the local copy.
    const card = await page.evaluate(
      (id) => window.__tally.createCard({ walletId: id, merchant: "Myer", number: "6280 0012 3456 7890", pin: "4321", balanceCents: 5000 }),
      walletId
    );
    await page.evaluate(() => window.__tally.syncNow());
    await expect.poll(async () => (await view(page)).cards.map((c) => [c.merchant, c.balanceCents])).toEqual([["Myer", 5000]]);

    // The worker holds the shell; reload once so it controls the page.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

    // No signal: the reload still draws the app, from the cached shell and the local copy.
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Tally" })).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__tally.state().status)).toBe("ready");
    const offlineView = await view(page);
    expect(offlineView.cards).toMatchObject([{ id: card.id, merchant: "Myer", balanceCents: 5000, number: "6280001234567890" }]);
    // The PIN never reached the phone's copy.
    expect(JSON.stringify(await page.evaluate(() => window.__tally.state()))).not.toContain("4321");

    // A spend at the register, with no signal: it counts at once and waits.
    const spend = await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 1240 }), card.id);
    expect((await view(page)).cards[0]!.balanceCents).toBe(3760);
    expect((await page.evaluate(() => window.__tally.state())).outbox.map((e) => e.id)).toEqual([spend.id]);

    // Signal again: it syncs, and the server has it. After a reload under
    // emulated offline, Chromium reports navigator.onLine as true, so no
    // `online` event fires here (a phone's does) and the send comes with
    // sync's first retry, 5 s after the failure. Room for that retry.
    await context.setOffline(false);
    await expect.poll(() => page.evaluate(() => window.__tally.state().outbox.length), { timeout: 10_000 }).toBe(0);
    const server = await page.evaluate(() => window.__tally.serverSnapshot());
    expect(server.entries).toContainEqual(expect.objectContaining({ id: spend.id, amountCents: 1240 }));
    expect((await view(page)).cards[0]!.balanceCents).toBe(3760);

    // The session gone (a real 401 from the server): the copy stays, and sync says to sign in.
    await context.clearCookies();
    await page.evaluate(() => window.__tally.syncNow());
    expect(await page.evaluate(() => window.__tally.state().error)).toBe("signed-out");
    expect((await view(page)).cards).toMatchObject([{ merchant: "Myer", balanceCents: 3760 }]);
  });
});
