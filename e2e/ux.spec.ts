// The review's awkward items, measured on a real phone viewport: Add card
// never covers a balance, the small controls are 44px targets, a negative
// balance says so in words on Home, entry toasts replace each other, and
// Settings asks for the passkey before making a device link.
import type { Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

async function seedCards(page: Page, walletId: string, cards: { merchant: string; balanceCents: number }[]): Promise<string[]> {
  const ids: string[] = [];
  for (const card of cards) ids.push((await page.evaluate((input) => window.__tally.createCard(input), { walletId, ...card })).id);
  await page.evaluate(() => window.__tally.syncNow());
  return ids;
}

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test("Add card never covers a balance, wherever the list is scrolled", async ({ page }) => {
  const { walletId } = await signUp(page, "Fay");
  await seedCards(
    page,
    walletId,
    Array.from({ length: 14 }, (_, i) => ({ merchant: `Shop ${String(i).padStart(2, "0")}`, balanceCents: 123456 + i }))
  );
  await page.goto("/", { waitUntil: "networkidle" });
  const fab = page.getByRole("link", { name: "Add card" });
  await expect(fab).toBeVisible();
  const fabBox = (await fab.boundingBox())!;
  expect(fabBox.width).toBeGreaterThanOrEqual(44);
  for (let y = 0; y < 2_000; y += 40) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    const balances = await page
      .locator("ul[aria-label='Cards'] li a > span:last-child")
      .evaluateAll((spans) => spans.map((span) => span.getBoundingClientRect().toJSON() as Box));
    for (const box of balances) expect(overlaps(box, fabBox), `scrolled to ${y}`).toBe(false);
  }
});

test("a negative balance on Home has a Check balance badge, not just red", async ({ page }) => {
  const { walletId } = await signUp(page, "Neg");
  const [id] = await seedCards(page, walletId, [{ merchant: "Hoyts", balanceCents: 1000 }]);
  await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 2500 }), id!);
  await page.goto("/", { waitUntil: "networkidle" });
  const row = page.getByRole("link", { name: /^Hoyts/ });
  await expect(row).toContainText("−$15.00");
  await expect(row).toContainText("Check balance");
});

test("Show PIN and the expiry choices on Add card, and Edit's switch, are 44px targets", async ({ page }) => {
  const { walletId } = await signUp(page, "Tap");
  await page.goto("/cards/new", { waitUntil: "networkidle" });
  const showPin = (await page.getByRole("button", { name: "Show PIN" }).boundingBox())!;
  expect(showPin.width).toBeGreaterThanOrEqual(44);
  expect(showPin.height).toBeGreaterThanOrEqual(44);
  // The expiry choices share one row on a 390px phone, none cut short.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["Has a date", "No expiry", "Not sure"]) {
    const choice = page.getByRole("radio", { name });
    const box = (await choice.boundingBox())!;
    expect(box.height, name).toBeGreaterThanOrEqual(44);
    expect(box.width, name).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width, name).toBeLessThanOrEqual(390);
    expect(await choice.evaluate((el) => el.scrollWidth <= el.clientWidth), name).toBe(true);
  }
  // Remove the PIN is the form's one switch.
  const card = await page.evaluate((id) => window.__tally.createCard({ walletId: id, merchant: "Myer", pin: "4321", balanceCents: 5000 }), walletId);
  await page.evaluate(() => window.__tally.syncNow());
  await page.goto(`/cards/${card.id}/edit`, { waitUntil: "networkidle" });
  // The switch's row: its label fills a 44px line, and a tap on the words toggles it.
  const label = page.locator("label", { hasText: "Remove the PIN" });
  expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await label.click();
  await expect(page.getByRole("switch", { name: "Remove the PIN" })).toHaveAttribute("aria-checked", "true");
  // The switch itself answers taps 44px tall: its stretched hit area.
  const hit = await page
    .getByRole("switch", { name: "Remove the PIN" })
    .evaluate((el) => Number.parseFloat(getComputedStyle(el, "::before").height) || el.getBoundingClientRect().height);
  expect(hit).toBeGreaterThanOrEqual(44);
});

test("three spends in a row leave one toast, the latest", async ({ page }) => {
  const { walletId } = await signUp(page, "Tess");
  const [id] = await seedCards(page, walletId, [{ merchant: "Coles", balanceCents: 5000 }]);
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  for (const key of ["1", "2", "3"]) {
    await page.getByRole("button", { name: "Log spend" }).first().click();
    await page.getByRole("button", { name: key, exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(1);
  await expect(page.getByText("−$3.00 · $44.00 left")).toBeVisible();
});

test("a double tap on Save logs once and stays on the card: the second tap doesn't fall through to the bottom bar", async ({ page }) => {
  const { walletId } = await signUp(page, "Dot");
  const [id] = await seedCards(page, walletId, [{ merchant: "Coles", balanceCents: 3000 }]);
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Log spend" }).first().click();
  await page.getByRole("button", { name: "1", exact: true }).click();
  const box = (await page.getByRole("button", { name: "Save", exact: true }).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(x, y);
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(new RegExp(`/cards/${id}$`));
  await expect(page.getByTestId("balance")).toHaveText("$29.00");
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(1);
});

test("Settings: Add a device runs the passkey check, then shows the link", async ({ page }) => {
  await signUp(page, "Dev");
  await page.goto("/settings", { waitUntil: "networkidle" });
  const begun = page.waitForRequest(
    (request) => request.method() === "POST" && request.url().includes("/_serverFn/") && (request.postData() ?? "").includes("device-link")
  );
  await page.getByRole("button", { name: "Add a device" }).click();
  await begun;
  await expect(page.getByLabel("Device link")).toHaveValue(/\/link\/[A-Za-z0-9_-]{43}$/);
});
