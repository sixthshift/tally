// Weak signal ("lie-fi"): the server accepts the connection and never
// answers, as a shop with one bar does. The review's 04-liefi.mjs froze the
// server with SIGSTOP and found a blank screen for 20 seconds, because the
// service worker went to the network first for every page. Now the cached
// shell answers at once and the phone's own copy draws Home; a spend still
// logs; and after 15 seconds sync gives up and says so in the danger colour.
import { execSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

/** The e2e server's process: whatever listens on its port. */
function serverPid(): string {
  const pid = execSync("lsof -tiTCP:9978 -sTCP:LISTEN").toString().trim().split("\n")[0];
  if (!pid) throw new Error("no e2e server on :9978");
  return pid;
}

async function signUpWithCard(page: Page): Promise<string> {
  const { walletId } = await signUp(page, "Lena");
  const card = await page.evaluate(
    (id) => window.__tally.createCard({ walletId: id, merchant: "Myer", number: "6280001234567890", balanceCents: 5000 }),
    walletId
  );
  await page.evaluate(() => window.__tally.syncNow());
  return card.id;
}

test.describe("lie-fi", () => {
  // While frozen, requests hang and then fail; the browser logs those.
  test.use({ allowedErrors: [[/Failed to fetch/, /ERR_/, /signal is aborted/i, /aborted/i], { scope: "test" }] });

  test("with the server frozen, Home paints from the cached shell within 2 s, a spend logs, and sync says it can't reach Tally", async ({ page }) => {
    test.setTimeout(90_000);
    await signUpWithCard(page);
    // Let the service worker take control, so it holds the shell.
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
    await page.goto("about:blank");

    const pid = serverPid();
    execSync(`kill -STOP ${pid}`);
    try {
      const started = Date.now();
      // Not awaited: the page's `load` may wait on requests the frozen server never answers.
      void page.goto("/").catch(() => {});
      await expect(page.getByRole("link", { name: /^Myer/ })).toBeVisible({ timeout: 2_000 });
      expect(Date.now() - started).toBeLessThan(2_000);

      // At the register: the card, Log spend, $5.
      await page.getByRole("link", { name: /^Myer/ }).click();
      await page.getByRole("button", { name: "Log spend" }).first().click();
      await page.getByRole("button", { name: "5", exact: true }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("−$5.00 · $45.00 left")).toBeVisible({ timeout: 2_000 });

      // The session check hangs too: after 5 s sync stops waiting for it, its own
      // calls give up after 15 s, and the line turns to the danger colour.
      await page.getByRole("link", { name: "Cards", exact: true }).click();
      const line = page.getByRole("status").filter({ hasText: "Can't reach Tally" });
      await expect(line).toHaveText("Can't reach Tally · 1 waiting to send", { timeout: 30_000 });
      await expect(line).toHaveClass(/text-fg-danger/);
    } finally {
      execSync(`kill -CONT ${pid}`);
    }

    // Back to normal: the spend goes through.
    await page.evaluate(() => window.__tally.syncNow());
    await expect.poll(() => page.evaluate(() => window.__tally.state().outbox.length), { timeout: 20_000 }).toBe(0);
  });
});
