// What every spec imports in place of @playwright/test. Its `page` fails the
// test on any uncaught error or console error, so every journey is also a
// check that nothing on its way threw. A test that expects one names it in `allowedErrors`.
import { test as base, expect, type Page } from "@playwright/test";

/** The e2e server (playwright.config.ts). A write must carry it as its Origin (src/server/core/middleware.ts). */
export const BASE = "http://localhost:9978";

type Fixtures = {
  /** Patterns of page errors this test expects; any other fails it. */
  allowedErrors: RegExp[];
  /** Go to `path` and resolve once the page has loaded and settled. */
  open: (path: string) => Promise<void>;
};

/**
 * An address of this test's own, from the range set aside for benchmarking
 * (198.18.0.0/15): the e2e server trusts loopback's X-Forwarded-For
 * (playwright.config.ts), so the login rate limit counts each test apart.
 */
function clientAddress(): string {
  const n = Math.floor(Math.random() * 65_536);
  return `198.18.${n >> 8}.${n & 255}`;
}

export const test = base.extend<Fixtures>({
  allowedErrors: [[], { option: true }],
  context: async ({ context }, use) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": clientAddress() });
    await use(context);
  },
  page: async ({ page, allowedErrors }, use) => {
    const errors: string[] = [];
    const record = (text: string) => {
      if (!allowedErrors.some((pattern) => pattern.test(text))) errors.push(`${page.url()}: ${text}`);
    };
    page.on("pageerror", (error) => record(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") record(message.text());
    });
    await use(page);
    expect(errors, "the page logged errors").toEqual([]);
  },
  // The server sends the shell and the browser draws the page once the
  // route's chunk arrives. A quiet network means it is in.
  open: async ({ page }, use) => {
    await use(async (path) => {
      await page.goto(path, { waitUntil: "networkidle" });
    });
  },
});

export { expect };

/** Give this page's browser a platform passkey store that always verifies the user (Chromium's virtual WebAuthn authenticator). */
export async function addAuthenticator(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

export type Seeded = { userId: string; walletId: string; link: string };

/** A new person with a wallet of their own, and the device link that signs them in (the e2e-only seed route). */
export async function seed(page: Page, name: string): Promise<Seeded> {
  return (await (await page.request.post("/api/e2e/person", { data: { name }, headers: { origin: BASE } })).json()) as Seeded;
}

/** A new person, signed in on this phone through their device link and its page. */
export async function signUp(page: Page, name: string): Promise<Seeded> {
  await addAuthenticator(page);
  const seeded = await seed(page, name);
  await page.goto(new URL(seeded.link).pathname, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Create passkey" }).click();
  await expect(page).toHaveURL(`${BASE}/`);
  return seeded;
}

/** Settings, then the wallet called `name`. */
export async function openWallet(page: Page, name = "Home"): Promise<void> {
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
}

/** Make a wallet in Settings, and stay there. */
export async function newWallet(page: Page, name: string): Promise<void> {
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "New wallet" }).click();
  await page.getByLabel("New wallet").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
}
