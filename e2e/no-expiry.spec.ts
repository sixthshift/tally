// Expiry is asked about, and "nobody knows" is said rather than hidden
// (docs/spec.md §3.2, §3.4, §3.5): the add form's three choices, the card's
// page, and Home's closed line, on a phone and with no signal. Files run in
// name order, and journeys.spec.ts needs a server nobody has joined yet.
import type { Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

test.use({ viewport: { width: 390, height: 844 } });

const choice = (page: Page, name: string) => page.getByRole("radiogroup", { name: "Expiry" }).getByRole("radio", { name });

test("adding a card asks, by keyboard too, and each answer shows on the card's page", async ({ page }) => {
  await signUp(page, "Exa");
  for (const [merchant, answer, words] of [
    ["Myer", "Has a date", "Expires 12 Mar 2099"],
    ["Coles", "No expiry", "No expiry"],
    ["Kmart", "Not sure", "Expiry not recorded"],
  ] as const) {
    await page.goto("/cards/new", { waitUntil: "networkidle" });
    await page.getByLabel(/^Shop/).fill(merchant);
    await page.getByRole("textbox", { name: /^Balance/ }).fill("50");
    for (const name of ["Has a date", "No expiry", "Not sure"]) await expect(choice(page, name)).toHaveAttribute("aria-checked", "false");

    // Not answered: refused, and focus is on the question.
    await page.getByRole("button", { name: "Save card" }).click();
    await expect(page.getByText(/^Choose one\./)).toBeVisible();
    await expect(choice(page, "Has a date")).toBeFocused();
    await expect(page).toHaveURL("/cards/new");

    if (answer === "Has a date") {
      await page.keyboard.press("Space");
      await page.getByLabel(/^Expiry date/).fill("2099-03-12");
    } else await page.keyboard.press(answer === "No expiry" ? "ArrowRight" : "ArrowLeft");
    await expect(choice(page, answer)).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Save card" }).click();
    await expect(page).toHaveURL(/\/cards\/[0-9a-f-]{36}$/);
    await expect(page.getByText(words, { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Add expiry" })).toHaveCount(answer === "Not sure" ? 1 : 0);
  }
});

test.describe("offline", () => {
  test.use({ allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

  test("Home's line opens with no signal, and goes once every card is answered", async ({ page, context }) => {
    const { walletId } = await signUp(page, "Una");
    // As an app from before the question sends them: no date, and no answer.
    for (const [merchant, balanceCents] of [
      ["Bunnings", 5000],
      ["Hoyts", 2000],
      ["Used up", 0],
    ] as const)
      await page.evaluate((input) => window.__tally.createCard(input), { walletId, merchant, balanceCents, expiresOn: null });
    await page.evaluate(() => window.__tally.syncNow());

    const line = page.getByText("Expiry not recorded");
    const list = page.getByRole("list", { name: "Expiry not recorded" });
    await context.setOffline(true);
    await expect(page.locator("summary")).toContainText("2 cards");
    await expect(list).toBeHidden();
    await line.click();
    await expect(list.getByRole("link")).toHaveCount(2);

    // No connection, so no link to an edit that can't be saved.
    await list.getByRole("link", { name: /Hoyts/ }).click();
    await expect(page.getByText("Expiry not recorded")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add expiry" })).toHaveCount(0);
    await context.setOffline(false);

    // Answer each: one never expires, the other has a date.
    await page.getByRole("link", { name: "Add expiry" }).click();
    await expect(choice(page, "Not sure")).toHaveAttribute("aria-checked", "true");
    await choice(page, "No expiry").click();
    await page.getByRole("button", { name: "Save changes" }).click();
    // The form has a "No expiry" of its own, so wait for the card's page first.
    await expect(page).toHaveURL(/\/cards\/[0-9a-f-]{36}$/);
    await expect(page.getByText("No expiry", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Back" }).click();
    await expect(page.locator("summary")).toContainText("1 card");
    await line.click();
    await list.getByRole("link", { name: /Bunnings/ }).click();
    await page.getByRole("link", { name: "Add expiry" }).click();
    await choice(page, "Has a date").click();
    await page.getByLabel(/^Expiry date/).fill("2099-03-12");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Expires 12 Mar 2099")).toBeVisible();
    await page.getByRole("link", { name: "Back" }).click();
    await expect(page.getByRole("list", { name: "Cards" }).getByRole("link")).toHaveCount(2);
    await expect(line).toHaveCount(0);
  });
});
