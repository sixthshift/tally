// A balance check that differs from what Tally expected (docs/spec.md §3.4):
// said with no signal, on the phone sizes it has to fit, and put right when the
// forgotten spend turns out to be waiting on another phone.
import type { Locator, Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 }, allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

const SIZES = [
  [390, 844],
  [320, 568],
] as const;

/** A fresh person with one card, on its page. Returns the card's id. */
async function openCard(page: Page, name: string, balanceCents: number): Promise<string> {
  const { walletId } = await signUp(page, name);
  const input = { walletId, merchant: "Coles", number: "6280001234567890123", balanceCents };
  const { id } = await page.evaluate((card) => window.__tally.createCard(card), input);
  await page.evaluate(() => window.__tally.syncNow());
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  return id;
}

async function enter(page: Page, digits: string) {
  for (const key of digits) await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const recordCheck = async (page: Page, digits: string) => {
  await page.getByRole("button", { name: "Check balance" }).first().click();
  await enter(page, digits);
};

/** Whether `locator` is wholly on screen, with nothing over it or cutting it off. */
async function showsInFull(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight || element.scrollWidth > element.clientWidth) return false;
    for (let i = 0; i <= 10; i++)
      for (let j = 0; j <= 10; j++) {
        const hit = document.elementFromPoint(box.left + 1 + ((box.width - 2) * i) / 10, box.top + 1 + ((box.height - 2) * j) / 10);
        if (hit === null || !(element.contains(hit) || hit.contains(element))) return false;
      }
    return true;
  });
}

test("less than expected, found offline: the message and the row say it's counted, and undoing says what will be left", async ({ page, context }) => {
  const id = await openCard(page, "Gap", 5000);
  await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 1240 }), id);
  await page.evaluate(() => window.__tally.syncNow());
  await context.setOffline(true);
  await recordCheck(page, "25");
  await expect(page.getByTestId("balance")).toHaveText("$25.00");
  const message = page.getByRole("status").filter({ hasText: "Balance set to $25.00" });
  await expect(message).toContainText("$12.60 less than expected. That's counted now, so there's nothing more to log.");
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => showsInFull(message), `${width}x${height}`).toBe(true);
    await expect(message.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
    await expect(message.getByRole("button", { name: "Dismiss" })).toBeInViewport({ ratio: 1 });
  }
  const row = page.getByRole("listitem").filter({ hasText: "Balance check" });
  await expect(row).toContainText("$12.60 less than expected · already counted");

  // Asked while the message is still up: it gets out of the way.
  await expect(message).toBeVisible();
  await page.getByRole("button", { name: "Undo balance check of $25.00" }).click();
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => showsInFull(page.getByRole("dialog").getByText("The balance will be $37.60.")), `${width}x${height}`).toBe(true);
  }
  await expect(message).toHaveCount(0);
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Undo starting balance of $50.00" }).click();
  await expect(page.getByRole("dialog", { name: "Undo the starting balance?" })).toContainText("The balance will be $25.00.");
  await page.getByRole("button", { name: "Cancel" }).click();

  await context.setOffline(false);
  await expect.poll(async () => (await page.evaluate(() => window.__tally.serverSnapshot())).entries.filter((e) => e.amountCents === 2500).length).toBe(1);
  await expect(row).toContainText("$12.60 less than expected · already counted");
  await page.goto("/activity", { waitUntil: "networkidle" });
  await expect(page.getByRole("listitem").filter({ hasText: "Balance check" })).toContainText("$12.60 less than expected · already counted");
});

test("the forgotten spend was waiting on another phone: the row goes by itself and the balance stays", async ({ page, context, browser }) => {
  const id = await openCard(page, "Two", 3760);
  // A second phone with the same account, carrying the first one's session.
  const other = await browser.newContext({ storageState: await context.storageState() });
  const phone = await other.newPage();
  await phone.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await expect(phone.getByTestId("balance")).toHaveText("$37.60");
  await other.setOffline(true);
  await phone.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 1260 }), id);

  await recordCheck(page, "25");
  const gap = page.getByText("$12.60 less than expected · already counted");
  await expect(gap).toBeVisible();
  await page.evaluate(() => window.__tally.syncNow());

  await other.setOffline(false);
  await phone.evaluate(() => window.__tally.syncNow());
  await expect(phone.getByTestId("balance")).toHaveText("$25.00");
  await page.evaluate(() => window.__tally.syncNow());
  await expect(page.getByRole("listitem").filter({ hasText: "−$12.60" })).toBeVisible();
  await expect(gap).toHaveCount(0);
  await expect(page.getByTestId("balance")).toHaveText("$25.00");
  await other.close();
});

test("a used-up card checked from its full-screen barcode: the message waits for the barcode to close", async ({ page }) => {
  await openCard(page, "Bar", 0);
  await page.getByRole("button", { name: "Show barcode full screen" }).click();
  await page.getByRole("dialog", { name: "Coles barcode" }).getByRole("button", { name: "Check balance" }).click();
  await enter(page, "5");
  await expect(page.getByRole("status").filter({ hasText: "Balance set to $5.00" })).toContainText("$5.00 more than expected.");
  await expect(page.getByTestId("balance")).toHaveText("$5.00");
  // Matching: nothing to add to the history.
  await recordCheck(page, "5");
  await expect(page.getByText("Just what Tally expected.")).toBeVisible();
  await expect(page.getByText("already counted")).toHaveCount(1);
});
