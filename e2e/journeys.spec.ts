// The user journeys of docs/spec.md §3, through the real UI on a phone, with
// Chromium's virtual WebAuthn authenticator standing in for the phone's
// passkey store. The first journey spends the one-time setup link; the rest
// each sign up a fresh person (a device link from the e2e-only seed route,
// opened in the UI), so they don't share cards.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { type BrowserContext, devices, type Page } from "@playwright/test";
import { addAuthenticator, BASE, expect, signUp, test } from "./fixtures";
import { DATA_DIR, SETUP_TOKEN } from "./playwright.config";

/** `YYYY-MM-DD`, `days` from today on this machine's calendar. */
function inDays(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** How many accounts have this name, read from the e2e server's own database: no page counts accounts for anyone but the admin. */
function accountsNamed(name: string): number {
  const script = `
    const { Database } = require("bun:sqlite");
    const [path, name] = process.argv.slice(1);
    process.stdout.write(String(new Database(path, { readonly: true }).query("SELECT count(*) AS n FROM user WHERE name = ?").get(name).n));`;
  const { stdout } = spawnSync("bun", ["--no-env-file", "-e", script, join(DATA_DIR, "tally.db"), name], { encoding: "utf8" });
  return Number(stdout || Number.NaN);
}

type NewCard = { merchant: string; balance: string; number?: string; pin?: string; expiresOn?: string };

/** Add a card through the Add card screen, landing on its page. */
async function addCard(page: Page, card: NewCard): Promise<void> {
  await page.goto("/cards/new", { waitUntil: "networkidle" });
  await page.getByLabel(/^Merchant/).fill(card.merchant);
  await page.getByRole("textbox", { name: /^Balance/ }).fill(card.balance);
  if (card.number) await page.getByRole("textbox", { name: /^Card number/ }).fill(card.number);
  if (card.pin) await page.getByLabel("PIN", { exact: true }).fill(card.pin);
  await page.getByRole("radio", { name: card.expiresOn ? "Has a date" : "No expiry" }).click();
  if (card.expiresOn) await page.getByLabel(/^Expiry date/).fill(card.expiresOn);
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(page).toHaveURL(/\/cards\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: card.merchant })).toBeVisible();
}

/** Type an amount on the open sheet's keypad and save. */
async function keyIn(page: Page, amount: string): Promise<void> {
  for (const key of amount) await page.getByRole("button", { name: key === "." ? "Decimal point" : key, exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
}

const balance = (page: Page) => page.getByTestId("balance");

test.describe("first run", () => {
  // The spent setup link is refused with a 404 from /api/auth, which the browser logs.
  // Wrapped once more: test.use reads a bare array as [value, options].
  test.use({ allowedErrors: [[/status of 404/], { scope: "test" }] });

  test("set up, add a card expiring soon, log a spend, undo it, log it again", async ({ page, open, browser }) => {
    await addAuthenticator(page);

    // First run: the setup link, a name, a passkey; the empty home screen's one call to action.
    await open(`/setup?token=${SETUP_TOKEN}`);
    await page.getByLabel("Your name").fill("Ann");
    await page.getByRole("button", { name: "Create passkey" }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { level: 1, name: "Tally" })).toBeVisible();
    await page.getByRole("link", { name: "Add your first card" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Add card" })).toBeVisible();

    await addCard(page, { merchant: "Myer", balance: "50", number: "6280 0012 3456 7890", pin: "4321", expiresOn: inDays(20) });
    await expect(balance(page)).toHaveText("$50.00");

    // Home lists it under Expiring soon, with its days left.
    await page.getByRole("link", { name: "Back" }).click();
    const soon = page.getByRole("region", { name: "Expiring soon" });
    await expect(soon.getByRole("link", { name: /Myer/ })).toContainText("20 days");

    // At the register: open it, Log spend, $12.40, Save.
    await soon.getByRole("link", { name: /Myer/ }).click();
    await page.getByRole("button", { name: "Log spend" }).click();
    await keyIn(page, "12.40");
    await expect(page.getByText("−$12.40 · $37.60 left")).toBeVisible();
    await expect(balance(page)).toHaveText("$37.60");

    // Undo puts it back; then it's logged again for real.
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(balance(page)).toHaveText("$50.00");
    await expect(page.getByRole("listitem").filter({ hasText: "Undone by You" })).toBeVisible();
    await page.getByRole("button", { name: "Log spend" }).click();
    await keyIn(page, "12.40");
    await expect(balance(page)).toHaveText("$37.60");

    // The setup link is spent: a second phone opening it is refused.
    const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: BASE });
    try {
      const other = await context.newPage();
      await addAuthenticator(other);
      await other.goto(`/setup?token=${SETUP_TOKEN}`, { waitUntil: "networkidle" });
      await other.getByLabel("Your name").fill("Mallory");
      await other.getByRole("button", { name: "Create passkey" }).click();
      await expect(other.getByRole("alert")).toHaveText("This link has expired or has already been used.");
    } finally {
      await context.close();
    }
  });
});

test("sign out and back in with the same passkey, then invite a second person", async ({ page, open, browser }) => {
  await signUp(page, "Ann");
  await expect(page.getByRole("heading", { level: 1, name: "Tally" })).toBeVisible();
  // The session cookie: HttpOnly, SameSite=Lax, Secure in production (§7.1).
  const session = (await page.context().cookies()).find((c) => c.name.endsWith("better-auth.session_token"));
  expect(session).toMatchObject({ httpOnly: true, secure: true, sameSite: "Lax" });

  // Sign out (which wipes the phone's copy), then back in with the same passkey.
  await open("/signin");
  await expect(page.getByText("You're signed in as Ann.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL("/");
  await open("/signin");
  await expect(page.getByText("You're signed in as Ann.")).toBeVisible();

  // Ann owns Home, and makes an invite.
  await open("/settings");
  const home = page.getByRole("article", { name: "Home" });
  await expect(home.getByRole("list", { name: "Members of Home" }).getByRole("listitem")).toHaveCount(1);
  await expect(home.getByRole("listitem").first()).toContainText("Ann (you)Owner");
  await home.getByRole("button", { name: "Invite someone" }).click();
  const inviteUrl = await home.getByLabel("Invite link").inputValue();
  expect(inviteUrl).toMatch(/^http:\/\/localhost:9978\/invite\/[A-Za-z0-9_-]{43}$/);
  await expect(home.getByText(/^From Ann, until /)).toBeVisible();

  // Bob opens it on his own phone, names himself, makes a passkey, and is in Home.
  const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: "http://localhost:9978" });
  try {
    const bob = await secondPhone(context);
    // Chat apps fetch a link to preview it. Its HTML is any other link's, with no names.
    const html = async (url: string) => {
      const text = await (await context.request.get(url)).text();
      const nonce = text.match(/nonce="([^"]+)"/)![1]!;
      // Every request has a nonce and a time of its own.
      return text
        .replaceAll(new URL(url).pathname, "")
        .replaceAll(nonce, "")
        .replace(/\bu:\d{13}/, "");
    };
    const preview = await html(inviteUrl);
    expect(preview).toContain("<title>Tally</title>");
    expect(preview).not.toMatch(/Ann|“|invited/);
    expect(preview).toBe(await html(`${BASE}/invite/made-up`));
    // The longest names, with nowhere to break, fit the narrowest phone.
    const size = bob.page.viewportSize()!;
    await bob.page.route("**/api/invite", (route) => route.fulfill({ json: { inviterName: "M".repeat(80), walletName: "W".repeat(80) } }));
    await bob.page.setViewportSize({ width: 320, height: 568 });
    await bob.page.goto(inviteUrl, { waitUntil: "networkidle" });
    await expect(bob.page.getByText("W".repeat(80))).toBeVisible();
    expect(await bob.page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await bob.page.unroute("**/api/invite");
    await bob.page.setViewportSize(size);

    await bob.page.goto(inviteUrl, { waitUntil: "networkidle" });
    await expect(bob.page.getByText("Ann invited you to the wallet “Home”. Everyone in the wallet sees its cards and their balances.")).toBeVisible();
    await expect(bob.page).toHaveTitle("Join a wallet · Tally");
    await bob.page.getByLabel("Your name").fill("Bob");
    await bob.page.getByRole("button", { name: "Create passkey" }).click();
    await expect(bob.page).toHaveURL("/");
    await bob.page.goto("/settings", { waitUntil: "networkidle" });
    const shared = bob.page.getByRole("list", { name: "Members of Home" }).getByRole("listitem");
    await expect(shared.filter({ hasText: "Ann" })).toContainText("Owner");
    await expect(shared.filter({ hasText: "Bob (you)" })).toContainText("Member");
    expect(bob.errors, "Bob's page logged errors").toEqual([]);
    // Used up now: opened again it says so, names nobody, and leads back.
    await bob.page.goto(inviteUrl, { waitUntil: "networkidle" });
    await expect(bob.page.getByRole("alert")).toHaveText("This link has expired or has already been used.");
    await expect(bob.page.getByText("invited you")).toHaveCount(0);
    await bob.page.getByRole("link", { name: "Back to cards" }).click();
    await expect(bob.page).toHaveURL("/");

    // Ann's copy syncs on open: Bob is in, and the invite is used up.
    await page.reload({ waitUntil: "networkidle" });
    const members = home.getByRole("list", { name: "Members of Home" }).getByRole("listitem");
    await expect(members.filter({ hasText: "Bob" })).toContainText("Member");
    await expect(home.getByText(/^From Ann, until /)).toHaveCount(0);

    // Ann owns the wallet, so she can remove him. An invite he could have been holding goes with him.
    const inviteAgain = async () => {
      await home.getByRole("button", { name: "Invite someone" }).click();
      return home.getByLabel("Invite link").inputValue();
    };
    const held = await inviteAgain();
    await members.getByRole("button", { name: "Remove Bob from Home" }).click();
    await expect(page.getByRole("dialog")).toContainText("Invites to Home not used yet will stop working.");
    await page.getByRole("button", { name: "Remove Bob", exact: true }).click();
    await expect(members).toHaveCount(1);
    await expect(home.getByLabel("Invite link")).toHaveCount(0);
    await expect(home.getByText(/^From Ann, until /)).toHaveCount(0);
    await bob.page.goto(held, { waitUntil: "networkidle" });
    await expect(bob.page.getByRole("alert")).toHaveText("This link has expired or has already been used.");

    // Asked back while signed out, Bob signs in on the invite itself, and joins as himself.
    await bob.page.goto("/signin", { waitUntil: "networkidle" });
    await bob.page.getByRole("button", { name: "Sign out" }).click();
    await expect(bob.page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
    const back = await inviteAgain();
    await bob.page.goto(back, { waitUntil: "networkidle" });
    await bob.page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(bob.page.getByText("You're signed in as Bob. Ann invited you to the wallet “Home”. Join it?")).toBeVisible();
    expect(bob.page.url()).toBe(back);
    await bob.page.getByRole("button", { name: "Join wallet" }).click();
    await expect(bob.page).toHaveURL("/");
    expect(accountsNamed("Bob")).toBe(1);
    await page.reload({ waitUntil: "networkidle" });
    await expect(members).toHaveCount(2);
    expect(bob.errors.splice(0).filter((error) => !/status of 404/.test(error))).toEqual([]);
  } finally {
    await context.close();
  }
});

test.describe("offline", () => {
  // Offline, the browser logs every request it can't make (the session check, for one).
  test.use({ allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

  test("a spend logged with no signal counts at once, survives a reload, and syncs when the signal is back", async ({ page, context }) => {
    await signUp(page, "Olive");
    await addCard(page, { merchant: "Coles", balance: "50", number: "9300633000123" });
    const cardUrl = page.url();

    // Let the service worker take control, so an offline reload has a shell.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

    await context.setOffline(true);
    await page.getByRole("button", { name: "Log spend" }).click();
    await keyIn(page, "8.50");
    // The toast is the sign it's saved on the phone.
    await expect(page.getByText("−$8.50 · $41.50 left")).toBeVisible();
    await expect(balance(page)).toHaveText("$41.50");
    await expect(page.getByRole("listitem").filter({ hasText: "Waiting to send" })).toBeVisible();

    // Reloaded with no signal: the cached shell, the phone's own copy, the spend still there.
    await page.reload();
    await expect(balance(page)).toHaveText("$41.50");
    await page.getByRole("link", { name: "Cards", exact: true }).click();
    // "Offline · …" or, when the browser still claims a network after the reload, "Can't reach Tally · …".
    await expect(page.getByRole("status").filter({ hasText: /^(Offline|Can't reach Tally)/ })).toContainText("1 waiting to send");

    // Signal again: it sends, and the sync line says so. After a reload
    // under emulated offline, Chromium reports navigator.onLine as true, so
    // reconnecting fires no `online` event here (a phone's does) and the send
    // comes with sync's first retry, 5 s after the failure. Room for that retry.
    await context.setOffline(false);
    await expect(page.getByRole("status").filter({ hasText: /^Synced/ })).toBeVisible({ timeout: 10_000 });
    // The server has it: asked directly, not read from the phone's own copy.
    const cardId = new URL(cardUrl).pathname.split("/").pop();
    const onServer = await page.evaluate(() => window.__tally.serverSnapshot());
    expect(onServer.entries).toContainEqual(expect.objectContaining({ cardId, kind: "spend", amountCents: 850 }));
    await page.goto(cardUrl, { waitUntil: "networkidle" });
    await expect(balance(page)).toHaveText("$41.50");
    await expect(page.getByRole("listitem").filter({ hasText: "Waiting to send" })).toHaveCount(0);
  });
});

test("Reveal PIN shows it after a passkey check, hides it after 30 seconds, and the history shows the reveal", async ({ page }) => {
  await signUp(page, "Pia");
  await addCard(page, { merchant: "David Jones", balance: "100", number: "5021 0000 1111 2222", pin: "8642" });

  await page.clock.install();
  await page.getByRole("button", { name: "Reveal PIN" }).click();
  await expect(page.getByLabel("PIN", { exact: true })).toHaveText("8642");
  await expect(page.getByText(/Hides in \d+ s/)).toBeVisible();

  await page.clock.runFor(30_000);
  await expect(page.getByText("8642")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reveal PIN" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "PIN revealed by you" })).toBeVisible();
});

/** A second phone: its own context and authenticator, failing the test on any page error, as the `page` fixture does. */
async function secondPhone(context: BrowserContext): Promise<{ page: Page; errors: string[] }> {
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await addAuthenticator(page);
  return { page, errors };
}

test("a second person joins on a poor connection, sees the card and logs a spend; the first sees it in Activity", async ({ page, browser }) => {
  await signUp(page, "Quinn");
  await addCard(page, { merchant: "Bunnings", balance: "60", number: "5550001111" });

  await page.getByRole("link", { name: "Settings" }).click();
  const home = page.getByRole("article", { name: "Home" });
  await home.getByRole("button", { name: "Invite someone" }).click();
  const inviteUrl = await home.getByLabel("Invite link").inputValue();
  expect(inviteUrl).toMatch(/^http:\/\/localhost:9978\/invite\/[A-Za-z0-9_-]{43}$/);

  const context = await browser.newContext({ ...devices["Pixel 7"], baseURL: BASE });
  try {
    const rae = await secondPhone(context);
    await rae.page.goto(inviteUrl, { waitUntil: "networkidle" });
    const name = rae.page.getByLabel("Your name");
    const create = rae.page.getByRole("button", { name: "Create passkey" });
    const said = rae.page.getByRole("alert");
    // No signal: she's told, and what she typed is still there when it returns.
    await name.fill("Rae");
    await context.setOffline(true);
    await create.click();
    await expect(said).toHaveText("Can't reach Tally. Check your connection, then try again.");
    const checked = rae.page.waitForResponse("**/api/auth/get-session");
    await context.setOffline(false);
    await checked;
    await expect(name).toHaveValue("Rae");
    // The server makes her account, and the answer is lost, its cookie with it.
    await rae.page.route("**/api/auth/passkey/verify-registration", async (route) => {
      await route.fetch();
      await context.clearCookies();
      await route.abort();
    });
    await create.click();
    await expect(said).toHaveText("Can't reach Tally. Check your connection, then try again.");
    await create.click();
    await expect(said).toHaveText("This link has expired or has already been used.");
    await expect(rae.page.getByText("If you've already used it on this phone, sign in. If not, ask for a new link.")).toBeVisible();
    await expect(create).toHaveCount(0);
    // The passkey made then is all she needs.
    await rae.page.getByRole("link", { name: "Sign in" }).click();
    await rae.page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(rae.page).toHaveURL("/");
    expect(rae.errors.splice(0).filter((error) => !/ERR_INTERNET_DISCONNECTED|ERR_FAILED|status of 404/.test(error))).toEqual([]);
    await rae.page.getByRole("link", { name: /Bunnings/ }).click();
    await expect(balance(rae.page)).toHaveText("$60.00");
    await rae.page.getByRole("button", { name: "Log spend" }).click();
    await keyIn(rae.page, "15");
    await expect(balance(rae.page)).toHaveText("$45.00");
    await rae.page.getByRole("link", { name: "Cards", exact: true }).click();
    await expect(rae.page.getByRole("status").filter({ hasText: /^Synced/ })).toBeVisible();
    expect(rae.errors, "Rae's page logged errors").toEqual([]);
  } finally {
    await context.close();
  }

  // Quinn's phone syncs on open and shows who spent what.
  await page.goto("/activity", { waitUntil: "networkidle" });
  await expect(page.getByRole("listitem").filter({ hasText: "Rae" })).toContainText("Bunnings");
  await expect(page.getByRole("listitem").filter({ hasText: "Rae" })).toContainText("−$15.00");
  // One account came of her two tries.
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(home.getByRole("list", { name: "Members of Home" }).getByRole("listitem")).toHaveCount(2);
});

test("a card spent down to $0 leaves the cards list for the archive", async ({ page }) => {
  await signUp(page, "Sam");
  await addCard(page, { merchant: "Kmart", balance: "20", number: "77001234" });
  await page.getByRole("button", { name: "Log spend" }).click();
  await page.getByRole("button", { name: "Whole balance" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(balance(page)).toHaveText("$0.00");
  await expect(page.getByText("Used up")).toBeVisible();

  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL("/archive");
  await expect(page.getByRole("list", { name: "Archived cards" }).getByRole("link", { name: /Kmart/ })).toContainText("Used up");
  await page.getByRole("link", { name: "Cards", exact: true }).click();
  await expect(page.getByRole("list", { name: "Cards" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Archive/ })).toContainText("1 card");
});
