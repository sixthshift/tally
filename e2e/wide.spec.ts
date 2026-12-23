// The layout for a wide window (docs/spec.md §10): a sidebar on every page, the
// cards laid out, a second column, and questions in the middle. The same pages
// as on a phone, so what they do is tested elsewhere.
import type { Locator, Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

test.use({ viewport: { width: 1280, height: 800 } });

async function cards(page: Page, walletId: string): Promise<string[]> {
  const ids: string[] = [];
  for (const merchant of ["Bunnings", "Coles", "Hoyts", "Myer"]) {
    const card = { walletId, merchant, number: "6280001234567890", pin: "8642", balanceCents: 5000 };
    ids.push((await page.evaluate((input) => window.__tally.createCard(input), card)).id);
  }
  await page.evaluate(() => window.__tally.syncNow());
  return ids;
}

const box = async (part: Locator) => (await part.boundingBox())!;
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

test("the sidebar is on every page, marking where you are, and never over it", async ({ page }) => {
  const { walletId } = await signUp(page, "Wyn");
  const [id] = await cards(page, walletId);
  for (const [path, place] of [
    ["/", "Cards"],
    [`/cards/${id}`, "Cards"],
    ["/cards/new", "Cards"],
    ["/archive", "Cards"],
    ["/activity", "Activity"],
    ["/settings", "Settings"],
    ["/settings/devices", "Settings"],
    [`/settings/wallets/${walletId}`, "Settings"],
  ] as const) {
    await page.goto(path, { waitUntil: "networkidle" });
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: place, exact: true })).toHaveAttribute("aria-current", "page");
    const side = await box(nav);
    expect(side.height, path).toBe(800);
    expect((await box(page.locator("main"))).x, path).toBeGreaterThanOrEqual(side.x + side.width);
    await fits(page);
  }
});

test("Home lays the cards out, clear of each other", async ({ page }) => {
  const { walletId } = await signUp(page, "Xan");
  await cards(page, walletId);
  await page.goto("/", { waitUntil: "networkidle" });
  const all = await page.locator("main section ul li").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON() as DOMRect));
  expect(all).toHaveLength(4);
  expect(new Set(all.map(({ x }) => Math.round(x))).size).toBe(3);
  for (const a of all)
    for (const b of all) if (a !== b) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
});

test("a card's page puts paying beside its history, with one Log spend, and the sheet in the middle", async ({ page }) => {
  const { walletId } = await signUp(page, "Yul");
  const [id] = await cards(page, walletId);
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  const log = page.getByRole("button", { name: "Log spend" });
  await expect(log).toHaveCount(1);
  const [pay, history] = [await box(page.getByRole("button", { name: "Show barcode full screen" })), await box(page.getByRole("region", { name: "History" }))];
  expect(history.x).toBeGreaterThan(pay.x + pay.width);

  await log.click();
  const dialog = page.getByRole("dialog", { name: "Log spend" });
  // It slides up into place.
  await expect.poll(async () => (await box(dialog)).y + (await box(dialog)).height).toBeLessThan(780);
  const sheet = await box(dialog);
  expect(Math.abs(sheet.x + sheet.width / 2 - 640)).toBeLessThan(2);
  expect(sheet.y).toBeGreaterThan(20);
  await page.keyboard.type("12.40");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("balance")).toHaveText("$37.60");
});

test("narrowing the window mid-form goes back to the phone's layout and keeps what was typed", async ({ page }) => {
  await signUp(page, "Zed");
  await page.goto("/cards/new", { waitUntil: "networkidle" });
  await page.getByLabel(/^Shop/).fill("Myer");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  await expect(page.getByLabel(/^Shop/)).toHaveValue("Myer");
  await fits(page);
});
