// Two people on one phone, against the real server (docs/spec.md §6, §7.2): what
// Ann logged with no signal is never recorded as Bob's when his session is the
// one that reaches the server, and is sent as hers when she's back.
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { expect, type Seeded, signUp, test } from "./fixtures";

async function person(browser: Browser, baseURL: string, name: string, address: string): Promise<{ context: BrowserContext; page: Page; seeded: Seeded }> {
  const context = await browser.newContext({ baseURL, extraHTTPHeaders: { "x-forwarded-for": address } });
  const page = await context.newPage();
  const seeded = await signUp(page, name);
  return { context, page, seeded };
}

/** Swap whose session the browser carries, as signing in through another tab does. */
async function carry(context: BrowserContext, cookies: Awaited<ReturnType<BrowserContext["cookies"]>>) {
  await context.clearCookies();
  await context.addCookies(cookies);
}

test("a spend Ann queued isn't sent under Bob's session, waits for her, and is then recorded as hers", async ({ browser }) => {
  const baseURL = new URL(test.info().project.use.baseURL!).origin;
  const ann = await person(browser, baseURL, "Ann", "198.19.0.1");
  const bob = await person(browser, baseURL, "Bob", "198.19.0.2");
  const { page, context } = ann;
  const card = await page.evaluate((walletId) => window.__tally.createCard({ walletId, merchant: "Myer", balanceCents: 5000 }), ann.seeded.walletId);
  await page.evaluate(() => window.__tally.syncNow());

  await context.setOffline(true);
  const spend = await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 1000 }), card.id);
  const anns = await context.cookies();
  await carry(context, await bob.context.cookies());
  const answered = page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes("/_serverFn/"));
  await context.setOffline(false);
  await page.evaluate(() => window.__tally.syncNow());
  // Start answers a server function's refusal with a 200 that carries its words.
  expect(await (await answered).text()).toContain("Someone else logged these entries");

  // The tab is Bob's now, shows none of Ann's cards, and says whose spend is waiting.
  await expect.poll(() => page.evaluate(() => window.__tally.state().snapshot?.me.name)).toBe("Bob");
  expect(await page.evaluate(() => window.__tally.view().cards)).toEqual([]);
  await expect(page.getByText("1 change Ann logged here hasn't been sent")).toBeVisible();
  await expect(page.getByText(/couldn't be saved/)).toHaveCount(0);

  await carry(context, anns);
  await page.evaluate(() => window.__tally.syncNow());
  await expect.poll(() => page.evaluate(() => window.__tally.state().snapshot?.me.name)).toBe("Ann");
  await expect
    .poll(async () => (await page.evaluate(() => window.__tally.serverSnapshot())).entries)
    .toContainEqual(expect.objectContaining({ id: spend.id, createdByName: "Ann" }));
  await context.close();
  await bob.context.close();
});
