// Deleting, restoring and moving a card two people share (docs/spec.md §3.4 to
// §3.6), on two phones: what each of them sees, and what becomes of a spend
// that was waiting on the other one.
import type { Browser, BrowserContext, Page, Request } from "@playwright/test";
import { addAuthenticator, BASE, expect, signUp, test } from "./fixtures";

const PHONE = { width: 390, height: 844 };
test.use({ viewport: PHONE, allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

const sync = (page: Page) => page.evaluate(() => window.__tally.syncNow());
const spend = (page: Page, cardId: string) => page.evaluate((id) => window.__tally.logEntry({ cardId: id, kind: "spend", amountCents: 1240 }), cardId);

/** Ann on `page`, Bob on a phone of his own, in one wallet through Ann's invite. */
async function household(page: Page, browser: Browser): Promise<{ walletId: string; bob: { page: Page; context: BrowserContext } }> {
  const { walletId } = await signUp(page, "Ann");
  await page.goto("/settings", { waitUntil: "networkidle" });
  const home = page.getByRole("article", { name: "Home" });
  await home.getByRole("button", { name: "Invite someone" }).click();
  const invite = await home.getByLabel("Invite link").inputValue();
  const context = await browser.newContext({ baseURL: BASE, viewport: PHONE, extraHTTPHeaders: { "x-forwarded-for": `198.19.1.${walletId.charCodeAt(0)}` } });
  const bob = await context.newPage();
  await addAuthenticator(bob);
  await bob.goto(invite, { waitUntil: "networkidle" });
  await bob.getByLabel("Your name").fill("Bob");
  await bob.getByRole("button", { name: "Create passkey" }).click();
  await expect(bob).toHaveURL("/");
  return { walletId, bob: { page: bob, context } };
}

async function card(page: Page, walletId: string, merchant: string, label?: string): Promise<string> {
  const input = { walletId, merchant, label, number: "6280001234567890", balanceCents: 5000 };
  const { id } = await page.evaluate((data) => window.__tally.createCard(data), input);
  await sync(page);
  return id;
}

async function deleteFromPage(page: Page, id: string, name: string) {
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog", { name: `Delete ${name}?` })).toContainText("Anyone in the wallet now can restore it from the archive.");
  await page.getByRole("button", { name: "Delete Myer" }).click();
  await expect(page).toHaveURL("/");
}

/** Nothing runs off the side at the sizes a phone has. */
async function fits(page: Page) {
  for (const size of [{ width: 320, height: 568 }, PHONE]) {
    await page.setViewportSize(size);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${size.width}`).toBeLessThanOrEqual(0);
  }
}

test("Undo brings a deleted card straight back; its history keeps both", async ({ page }) => {
  const { walletId } = await signUp(page, "Solo");
  const id = await card(page, walletId, "Myer", "Birthday");
  await deleteFromPage(page, id, "Myer (Birthday)");
  const message = page.getByRole("status").filter({ hasText: "Myer deleted" });
  await expect(message.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
  // It was the only card: Home still says what happened, and leads to the way back.
  await expect(page.getByText("No cards here now.")).toBeVisible();
  await message.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Myer restored")).toBeVisible();
  await page.getByRole("link", { name: /Myer/ }).click();
  await expect(page.getByTestId("balance")).toHaveText("$50.00");
  await expect(page.getByText(/^Deleted by You/)).toBeVisible();
  await expect(page.getByText(/^Restored by You/)).toBeVisible();
});

test("Bob spends offline on a card Ann deletes: he's told it was saved, restores the card, and both see the spend", async ({ page, browser }) => {
  const { walletId, bob } = await household(page, browser);
  const id = await card(page, walletId, "Myer", "Birthday");
  await sync(bob.page);
  await bob.context.setOffline(true);
  await spend(bob.page, id);
  await deleteFromPage(page, id, "Myer (Birthday)");

  await bob.context.setOffline(false);
  const told = bob.page.getByRole("status").filter({ hasText: "Your spend on Myer was saved, but the card has been deleted" });
  await expect(told).toContainText("It still counts if the card is restored.");
  await bob.page.getByRole("textbox", { name: "Search cards" }).fill("myer");
  await expect(bob.page.getByText("No cards match “myer”.")).toBeVisible();
  await expect(bob.page.getByText("Ann deleted Myer (Birthday) · just now")).toBeVisible();
  await bob.page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await expect(bob.page.getByText("Activity says who did that. If its whole wallet has gone, ask one of the wallet's owners.")).toBeVisible();

  await bob.page.goto("/archive", { waitUntil: "networkidle" });
  await bob.page.getByRole("link", { name: "Deleted cards" }).click();
  const row = bob.page.getByRole("list", { name: "Deleted cards" }).getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Myer (Birthday)");
  await expect(row).toContainText("$37.60");
  await expect(row).toContainText("Deleted by Ann · just now");
  await expect(row.getByText("Home")).toBeHidden(); // he is in one wallet
  await fits(bob.page);

  // No signal: the list is not kept.
  await bob.context.setOffline(true);
  await expect(bob.page.getByText("Deleted cards need a connection.")).toBeVisible();
  await expect(row).toHaveCount(0);
  await bob.context.setOffline(false);
  await row.getByRole("button", { name: "Restore Myer (Birthday)" }).click();
  await expect(bob.page.getByText("Myer restored")).toBeVisible();
  await expect(bob.page.getByRole("heading", { name: "Nothing to restore" })).toBeVisible();

  for (const phone of [page, bob.page]) {
    await sync(phone);
    await phone.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    await expect(phone.getByTestId("balance")).toHaveText("$37.60");
    await phone.goto("/activity", { waitUntil: "networkidle" });
    await expect(phone.getByRole("listitem").filter({ hasText: "−$12.40" })).toBeVisible();
    await expect(phone.getByText(/deleted Myer/)).toHaveCount(0);
  }
  await bob.context.close();
});

test("Ann moves a card to her own wallet: Bob's search and Activity say so, offline too, without naming the wallet", async ({ page, browser }) => {
  const { walletId, bob } = await household(page, browser);
  const id = await card(page, walletId, "Myer", "Birthday");
  await card(page, walletId, "Coles");
  await sync(bob.page);
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByLabel("New wallet").fill("Hidden");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("article", { name: "Hidden" })).toBeVisible();
  await bob.context.setOffline(true);
  await spend(bob.page, id);
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await page.getByRole("button", { name: "Move to Hidden" }).click();
  await expect(page.getByText("Moved to Hidden")).toBeVisible();

  await bob.context.setOffline(false);
  const refused = bob.page.getByRole("alert").filter({ hasText: "Your spend on Myer couldn't be saved" });
  await expect(refused).toContainText("You can't see that card any more. If you used it, tell whoever has it.");
  await expect(bob.page.getByRole("link", { name: /Myer/ })).toHaveCount(0);
  await bob.context.setOffline(true);
  const line = bob.page.getByText("Ann moved Myer (Birthday) to a wallet you're not in · just now");
  await bob.page.getByRole("textbox", { name: "Search cards" }).fill("birthday");
  await expect(line).toBeVisible();
  await fits(bob.page);
  await bob.page.getByRole("link", { name: "Activity" }).click();
  await expect(line).toBeVisible();
  await expect(bob.page.getByText("Hidden")).toHaveCount(0);
  expect(await bob.page.evaluate(() => JSON.stringify(window.__tally.state()))).not.toContain("Hidden");
  await bob.context.close();
});

test("Ann deletes the wallet she shares with Bob, restores it, then removes him: he keeps his late spend, and is told when he has no wallet", async ({
  page,
  browser,
}) => {
  const { walletId, bob } = await household(page, browser);
  const id = await card(page, walletId, "Myer", "Birthday");
  await sync(bob.page);
  await bob.context.setOffline(true);
  await spend(bob.page, id);
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Delete wallet" }).click();
  await expect(page.getByRole("dialog", { name: "Delete Home?" })).toContainText("Any of its owners can restore it in Settings.");
  await page.getByRole("button", { name: "Delete Home" }).click();
  const message = page.getByRole("status").filter({ hasText: "Home deleted" });
  await expect(message.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("article", { name: "Home" })).toHaveCount(0);
  await expect(page.getByText(/^Everyone in a wallet sees all its cards/)).toBeFocused();
  await expect(message.getByRole("button", { name: "Undo" })).toBeInViewport({ ratio: 1 });

  await bob.context.setOffline(false);
  const told = bob.page.getByRole("status").filter({ hasText: "Your spend on Myer was saved, but the card has been deleted" });
  await expect(told).toContainText("It still counts if the card is restored.");
  const noWallet = bob.page.getByRole("heading", { name: "You're not in a wallet" });
  await expect(noWallet).toBeVisible();
  await expect(bob.page.getByRole("link", { name: /Myer|Add card|Archive/ })).toHaveCount(0);
  await fits(bob.page);
  await bob.page.getByRole("link", { name: "Go to wallets" }).click();
  await expect(bob.page.getByText(/^Everyone in a wallet sees all its cards/)).toBeFocused();
  await expect(bob.page.getByRole("heading", { name: "Wallets", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(bob.page.getByLabel("New wallet")).toBeInViewport({ ratio: 1 });
  await expect(bob.page.getByRole("heading", { name: "Deleted wallets" })).toHaveCount(0);

  const row = page.getByRole("list", { name: "Deleted wallets" }).getByRole("listitem");
  await expect(row).toContainText("1 card · Deleted just now");
  await fits(page);
  await row.getByRole("button", { name: "Restore Home" }).click();
  await expect(page.getByText("Home restored")).toBeVisible();
  await expect(page.getByRole("article", { name: "Home" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Deleted wallets" })).toHaveCount(0);

  for (const phone of [page, bob.page]) {
    await sync(phone);
    await phone.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    await expect(phone.getByTestId("balance")).toHaveText("$37.60");
  }

  // Removed while he fills in a card: it stays as typed, and he hears why it can't be saved.
  await bob.page.goto("/cards/new", { waitUntil: "networkidle" });
  await bob.page.getByLabel(/^Merchant/).fill("Coles");
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Remove Bob from Home" }).click();
  await page.getByRole("button", { name: "Remove Bob", exact: true }).click();
  await expect(page.getByText("Just you")).toBeVisible();
  await sync(bob.page);
  await expect(bob.page.getByText("You're not in a wallet any more, so this card can't be saved.")).toBeVisible();
  await expect(bob.page.getByLabel(/^Merchant/)).toHaveValue("Coles");
  await expect(bob.page.getByRole("button", { name: "Save card" })).toBeDisabled();
  await bob.page.reload({ waitUntil: "networkidle" });
  await expect(noWallet).toBeVisible();
  await expect(bob.page.getByLabel(/^Merchant/)).toHaveCount(0);

  // Asked back, he joins, but the sync after it fails: he isn't told he's in no wallet. Once one works, the card is there.
  await page.getByRole("button", { name: "Invite someone" }).click();
  await bob.page.goto(await page.getByLabel("Invite link").inputValue(), { waitUntil: "networkidle" });
  const syncs = (request: Request) => request.method() === "GET" && request.url().includes("/_serverFn/");
  await bob.page.route("**/_serverFn/**", (route) => (syncs(route.request()) ? route.abort() : route.fallback()));
  await bob.page.getByRole("button", { name: "Join wallet" }).click();
  await expect(bob.page).toHaveURL("/");
  await expect(bob.page.getByRole("heading", { name: "No wallet on this phone yet" })).toBeVisible();
  await expect(noWallet).toHaveCount(0);
  await fits(bob.page);
  await bob.page.unroute("**/_serverFn/**");
  await sync(bob.page);
  await expect(bob.page.getByRole("link", { name: /Myer/ })).toBeVisible();
  await bob.context.close();
});
