// Signing out means signed out (docs/spec.md §3.8, §7.1), against the real
// server: the copy goes at once whatever the network does, the session ends as
// soon as the server can be told, and one device can sign the others out.
import type { BrowserContext, Page } from "@playwright/test";
import { addAuthenticator, BASE, expect, seed, signUp, test } from "./fixtures";

const OWED = "Your cards are gone from this phone. The sign-out will finish as soon as this phone can reach Tally.";

/** `name` signed in on this page, with one $50 card synced to the phone. Returns the card's id. */
async function signedInWithCard(page: Page, name: string): Promise<string> {
  const { walletId } = await signUp(page, name);
  const card = await page.evaluate(
    (id) => window.__tally.createCard({ walletId: id, merchant: "Myer", number: "6280001234567890", balanceCents: 5000 }),
    walletId
  );
  await page.evaluate(() => window.__tally.syncNow());
  await expect(page.getByRole("link", { name: /^Myer/ })).toBeVisible();
  return card.id;
}

/** Let the service worker hold the shell, so Tally opens with no signal. */
async function installed(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: "networkidle" });
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

async function sessionCookie(context: BrowserContext) {
  return (await context.cookies()).find((cookie) => cookie.name.endsWith("better-auth.session_token"))!;
}

/** Who the server says `cookie` signs in, asked from outside the browser. */
async function whoIs(cookie: { name: string; value: string }): Promise<string | undefined> {
  const response = await fetch(`${BASE}/api/auth/get-session`, { headers: { cookie: `${cookie.name}=${cookie.value}` } });
  return ((await response.json()) as { user: { name: string } } | null)?.user.name;
}

async function signOutFromSettings(page: Page) {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL("/signin");
}

/** How many cards each stored snapshot holds, read straight from IndexedDB. Empty when the phone has no copy. */
function storedCopies(page: Page): Promise<number[]> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("tally");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const all = await new Promise<{ cards: unknown[] }[]>((resolve, reject) => {
      const request = db.transaction("snapshot").objectStore("snapshot").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return all.map((snapshot) => snapshot.cards.length);
  });
}

/** End a session the way another device's request does: this browser isn't told, and keeps the cookie. */
async function endFromElsewhere(cookie: { name: string; value: string }) {
  await fetch(`${BASE}/api/auth/sign-out`, {
    method: "POST",
    headers: { origin: BASE, "content-type": "application/json", cookie: `${cookie.name}=${cookie.value}` },
    body: "{}",
  });
  expect(await whoIs(cookie)).toBeUndefined();
}

/** Tell a tab the signal is back, and ask whether a sign-out is still owed. */
function owedAfterNudge(tab: Page): Promise<boolean> {
  return tab.evaluate(() => {
    window.dispatchEvent(new Event("online"));
    return (JSON.parse(localStorage.getItem("tally:signed-out") ?? "[]") as { owed: boolean }[]).some(({ owed }) => owed);
  });
}

/** A promise and the function that settles it, for parking a request. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

test.describe("signing out when the server can't be told", () => {
  test.use({ allowedErrors: [[/ERR_/, /Failed to fetch/, /Failed to load resource/, /aborted/i], { scope: "test" }] });

  test("offline, closed and reopened offline, then online: no card comes back and the old session is dead", async ({ page, context }) => {
    await signedInWithCard(page, "Ola");
    await installed(page);
    const cookie = await sessionCookie(context);

    await context.setOffline(true);
    await signOutFromSettings(page);
    await expect(page.getByText(OWED)).toBeVisible();
    await expect(page.getByText("Failed to fetch")).toHaveCount(0);
    expect(await whoIs(cookie)).toBe("Ola");
    await page.close();

    const reopened = await context.newPage();
    await reopened.goto("/");
    await expect(reopened).toHaveURL(/\/signin$/);
    await expect(reopened.getByText(OWED)).toBeVisible();
    expect(await reopened.evaluate(() => window.__tally.view().cards)).toEqual([]);
    await reopened.close();

    await context.setOffline(false);
    const online = await context.newPage();
    await online.goto("/", { waitUntil: "networkidle" });
    await expect(online).toHaveURL(/\/signin$/);
    await expect(online.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
    await expect.poll(() => whoIs(cookie)).toBeUndefined();
    await online.goto("/", { waitUntil: "networkidle" });
    await expect(online).toHaveURL(/\/signin$/);
    expect(await online.evaluate(() => window.__tally.view().cards)).toEqual([]);
  });

  for (const [name, broken] of [
    ["never answers", "hang"],
    ["answers with an error", "error"],
  ] as const) {
    test(`a server that ${name} holds nothing up, and isn't taken for success`, async ({ page, context }) => {
      await signedInWithCard(page, "Sil");
      const cookie = await sessionCookie(context);
      await context.route("**/api/auth/end-session", (route) => (broken === "hang" ? undefined : route.fulfill({ status: 500, json: { message: "no" } })));
      await signOutFromSettings(page);
      expect(await page.evaluate(() => window.__tally.view().cards)).toEqual([]);
      await expect(page.getByText(OWED)).toBeVisible();
      expect(await whoIs(cookie)).toBe("Sil");

      await context.unrouteAll({ behavior: "ignoreErrors" });
      await page.goto("/", { waitUntil: "networkidle" });
      await expect(page).toHaveURL(/\/signin$/);
      await expect.poll(() => whoIs(cookie)).toBeUndefined();
      await expect(page.getByText(OWED)).toHaveCount(0);
    });
  }

  test("signing in after an offline sign-out, as yourself and as someone else, stays signed in", async ({ page, context }) => {
    await signedInWithCard(page, "Ivy");
    const first = await sessionCookie(context);
    await context.setOffline(true);
    await signOutFromSettings(page);
    await context.setOffline(false);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL("/");
    await expect(page.getByRole("link", { name: /^Myer/ })).toBeVisible();
    const second = await sessionCookie(context);
    expect(await whoIs(first)).toBeUndefined();

    // Again, and this time Jo signs in through a link of their own while the
    // sign-out still can't get through. When it does, it ends only the old session.
    const jo = await seed(page, "Jo");
    await context.route("**/api/auth/end-session", (route) => route.abort());
    await signOutFromSettings(page);
    await page.goto(new URL(jo.link).pathname, { waitUntil: "networkidle" });
    await expect(page.getByText(/The sign-out will finish/)).toBeVisible();
    await page.getByRole("button", { name: "Create passkey" }).click();
    await expect(page).toHaveURL("/");
    const third = await sessionCookie(context);
    await expect.poll(() => page.evaluate(() => window.__tally.state().snapshot?.me.name)).toBe("Jo");
    expect(await whoIs(second)).toBe("Ivy");
    await context.unrouteAll();
    await expect.poll(() => owedAfterNudge(page)).toBe(false);
    expect(await whoIs(second)).toBeUndefined();
    expect(await whoIs(third)).toBe("Jo");
    await page.goto("/", { waitUntil: "networkidle" });
    expect(await whoIs(third)).toBe("Jo");
    await expect.poll(() => page.evaluate(() => window.__tally.state().snapshot?.me.name)).toBe("Jo");
  });
});

test.describe("two tabs", () => {
  test.use({ allowedErrors: [[/ERR_/, /Failed to fetch/, /Failed to load resource/, /aborted/i], { scope: "test" }] });

  test("a tab in the middle of a sync doesn't store the cards again after a sign-out", async ({ page, context }) => {
    const id = await signedInWithCard(page, "Rob");
    const other = await context.newPage();
    await other.goto("/", { waitUntil: "networkidle" });
    const post = gate();
    let posts = 0;
    await other.route("**/_serverFn/**", async (route) => {
      if (route.request().method() === "POST" && ++posts === 1) await post.opened;
      await route.continue();
    });
    // This tab would send the other's spend for it, leaving nothing unsent.
    await page.route("**/_serverFn/**", (route) => (route.request().postData()?.includes("spend") ? route.abort() : route.continue()));
    await other.evaluate((cardId) => void window.__tally.logEntry({ cardId, kind: "spend", amountCents: 100 }), id);
    await expect.poll(() => posts).toBe(1);

    // The sign-out is never answered, so the session stays alive for the other tab's sync to use.
    await context.route("**/api/auth/end-session", () => undefined);
    await page.getByRole("link", { name: "Settings", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    // The other tab's spend is still unsent, so this asks first.
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /sign out/i })
      .click();
    await expect(page).toHaveURL("/signin");
    await expect.poll(() => storedCopies(page)).toEqual([]);

    post.open();
    await expect.poll(() => other.evaluate(() => window.__tally.state().syncing)).toBe(false);
    expect(await storedCopies(page)).toEqual([]);

    // Nor once the sign-out has gone through and nothing is owed.
    await context.unrouteAll({ behavior: "ignoreErrors" });
    for (const tab of [page, other]) {
      await expect.poll(() => owedAfterNudge(tab), { timeout: 30_000 }).toBe(false);
    }
    await other.close();
    await page.goto("/", { waitUntil: "networkidle" });
    await expect(page).toHaveURL(/\/signin$/);
    await expect(page.getByRole("link", { name: /^Myer/ })).toHaveCount(0);
    expect(await storedCopies(page)).toEqual([]);
    // The cookie stays, and names nobody (spec §7.1).
    expect(await whoIs(await sessionCookie(context))).toBeUndefined();
  });

  /** Hold back this tab's answers from `path`, after the server has acted on the request. */
  async function slowAnswers(tab: Page, path: string) {
    const answer = gate();
    let reached = 0;
    await tab.route(`**/api/auth/${path}`, async (route) => {
      const response = await route.fetch();
      reached += 1;
      await answer.opened;
      await route.fulfill({ response });
    });
    return { arrive: answer.open, reached: () => reached };
  }

  /** Sign in on `page` with another tab's answer still out, let it arrive, and check the new session outlives it. */
  async function signInAround(page: Page, context: BrowserContext, name: string, arrive: () => void) {
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    // Long enough for the sign-in to finish first.
    await page.waitForTimeout(1_500);
    arrive();
    await expect(page).toHaveURL("/", { timeout: 20_000 });
    await page.waitForTimeout(1_500);
    const now = await sessionCookie(context);
    expect(now).toBeDefined();
    expect(await whoIs(now)).toBe(name);
  }

  test("another tab's late sign-out answer doesn't end a new sign-in", async ({ page, context }) => {
    await signedInWithCard(page, "Rae");
    const other = await context.newPage();
    await other.goto("/", { waitUntil: "networkidle" });
    const slow = await slowAnswers(other, "end-session");
    // So that it's the other tab whose request is out.
    await page.route("**/api/auth/end-session", (route) => route.abort());
    await signOutFromSettings(page);
    await expect.poll(slow.reached).toBe(1);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await signInAround(page, context, "Rae", slow.arrive);
  });

  test("another tab's late session check doesn't end a new sign-in", async ({ page, context }) => {
    await signedInWithCard(page, "Ray");
    await endFromElsewhere(await sessionCookie(context));
    // The check carries the dead session's cookie, which Better Auth would clear.
    const other = await context.newPage();
    const slow = await slowAnswers(other, "get-session");
    await page.route("**/api/auth/get-session", (route) => route.fulfill({ json: null }));
    await page.goto("/signin", { waitUntil: "networkidle" });
    await other.goto("/");
    await expect.poll(slow.reached).toBe(1);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await signInAround(page, context, "Ray", slow.arrive);
  });
});

test.describe("a phone signed out from another device", () => {
  test.use({ allowedErrors: [[/ERR_/, /Failed to fetch/, /Failed to load resource/], { scope: "test" }] });

  test("opened again, online or offline, still shows its cards and its unsent spend", async ({ page, context }) => {
    const id = await signedInWithCard(page, "Lon");
    await installed(page);
    await context.setOffline(true);
    await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 700 }), id);
    await endFromElsewhere(await sessionCookie(context));
    await page.close();

    const offline = await context.newPage();
    await offline.goto("/");
    await expect(offline.getByRole("link", { name: /^Myer/ })).toContainText("$43.00");
    await expect(offline.getByText("Sign in to sync")).toHaveCount(0);
    // Not knowing its session has ended, it still logs.
    await offline.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 100 }), id);
    await offline.close();

    await context.setOffline(false);
    const online = await context.newPage();
    await online.goto("/", { waitUntil: "networkidle" });
    await expect(online).toHaveURL("/");
    await expect(online.getByText("Sign in to sync · 2 waiting to send")).toBeVisible();
    await online.getByRole("link", { name: /^Myer/ }).click();
    await expect(online.getByText("6280 0012 3456 7890")).toBeVisible();
    await expect(online.getByText("Waiting to send").first()).toBeVisible();
    await expect(online.getByRole("button", { name: "Log spend" }).first()).toBeDisabled();
  });
});

test("signing out my other devices stops them syncing, keeps their unsent spend, and keeps this one signed in", async ({ page, context, browser }) => {
  const cardId = await signedInWithCard(page, "Dee");
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Add a device" }).click();
  const link = await page.getByLabel("Device link").inputValue();

  const otherContext = await browser.newContext({ baseURL: BASE, extraHTTPHeaders: { "x-forwarded-for": "198.19.1.1" } });
  const other = await otherContext.newPage();
  await addAuthenticator(other);
  await other.goto(new URL(link).pathname, { waitUntil: "networkidle" });
  await other.getByRole("button", { name: "Create passkey" }).click();
  await expect(other).toHaveURL(`${BASE}/`);
  await expect(other.getByRole("link", { name: /^Myer/ })).toBeVisible();
  await otherContext.setOffline(true);
  const spend = await other.evaluate((id) => window.__tally.logEntry({ cardId: id, kind: "spend", amountCents: 700 }), cardId);

  await page.getByRole("button", { name: "Sign out my other devices" }).click();
  await expect(page.getByText(/keeps the copy of your cards it already has/)).toBeVisible();
  await page.getByRole("button", { name: "Sign out other devices" }).click();
  await expect(page.getByText("Your other devices are signed out")).toBeVisible();
  expect(await whoIs(await sessionCookie(context))).toBe("Dee");

  await otherContext.setOffline(false);
  await expect(other.getByText("Sign in to sync · 1 waiting to send")).toBeVisible();
  await other.goto("/signin", { waitUntil: "networkidle" });
  await other.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(other).toHaveURL(`${BASE}/`);
  await expect
    .poll(async () => (await page.evaluate(() => window.__tally.serverSnapshot())).entries)
    .toContainEqual(expect.objectContaining({ id: spend.id, amountCents: 700 }));

  // Removing the other device's passkey signs it out again, and leaves this one alone.
  await page.reload({ waitUntil: "networkidle" });
  await page
    .getByRole("button", { name: /^Remove passkey/ })
    .last()
    .click();
  await expect(page.getByText(/This also signs out all your other devices/)).toBeVisible();
  await page.getByRole("button", { name: "Remove passkey", exact: true }).click();
  await expect(page.getByText("Your only passkey, so it can't be removed.", { exact: false })).toBeVisible();
  expect(await whoIs(await sessionCookie(context))).toBe("Dee");
  await other.evaluate(() => window.__tally.syncNow());
  await expect(other.getByText("Sign in to sync")).toBeVisible();
  await otherContext.close();
});
