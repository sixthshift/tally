// Tally with a keyboard, a screen reader or enlarged text (docs/spec.md §3.3, §10):
// what each page is called and where focus lands, Enter saving an amount once,
// and nothing cut off or overlapping at one and a half times and twice the text size.
import type { Locator, Page } from "@playwright/test";
import { BASE, expect, newWallet, signUp, test } from "./fixtures";

const NUMBER = "6280001234567890123";

test.use({ viewport: { width: 390, height: 844 } });

async function addCard(page: Page, walletId: string, merchant: string, balanceCents = 5000): Promise<string> {
  const card = await page.evaluate((input) => window.__tally.createCard(input), { walletId, merchant, balanceCents, number: NUMBER, pin: "8642" });
  await page.evaluate(() => window.__tally.syncNow());
  return card.id;
}

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });

/** The page is called this, and the heading has focus. */
async function arrivedAt(page: Page, name: string, title: string) {
  await expect(heading(page, name)).toBeFocused();
  await expect(page).toHaveTitle(title);
}

test("each page has its own title, and a move to it puts focus on its heading", async ({ page }) => {
  const { walletId } = await signUp(page, "Ada");
  await addCard(page, walletId, "Coles");
  for (let i = 0; i < 14; i++) await addCard(page, walletId, `Shop ${i}`);
  const id = await addCard(page, walletId, "Zoo");
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page).toHaveTitle("Tally");
  // The first page is the browser's to announce.
  await expect(heading(page, "Tally")).not.toBeFocused();

  // By keyboard, from low in the list.
  const row = page.getByRole("link", { name: /^Zoo/ });
  await row.focus();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // A frame, so the router has heard of the scroll before the page changes.
  const scrolled = await page.evaluate(() => new Promise<number>((done) => requestAnimationFrame(() => setTimeout(() => done(window.scrollY)))));
  await page.keyboard.press("Enter");
  await arrivedAt(page, "Zoo", "Zoo · Tally");

  await page.getByRole("link", { name: "Edit card" }).click();
  await arrivedAt(page, "Edit card", "Edit card · Tally");
  await page.goBack();
  await arrivedAt(page, "Zoo", "Zoo · Tally");
  await page.goBack();
  await arrivedAt(page, "Tally", "Tally");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);

  await page.getByRole("link", { name: "Activity" }).click();
  await arrivedAt(page, "Activity", "Activity · Tally");
  await page.getByRole("link", { name: "Settings" }).click();
  await arrivedAt(page, "Settings", "Settings · Tally");

  // Deleting closes a dialog that handles its own focus, then leaves the page.
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  await expect(page).toHaveTitle("Zoo · Tally");
  await page.getByRole("button", { name: "Delete card" }).click();
  await page.getByRole("button", { name: "Delete Zoo" }).click();
  await arrivedAt(page, "Tally", "Tally");
});

test("the barcode and the sheet leave the title alone, and give focus back to what opened them", async ({ page }) => {
  const { walletId } = await signUp(page, "Bea");
  await addCard(page, walletId, "Coles");
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: /^Coles/ }).click();
  await arrivedAt(page, "Coles", "Coles · Tally");
  const opener = page.getByRole("button", { name: "Show barcode full screen" });
  await opener.click();
  const barcode = page.getByRole("dialog", { name: "Coles barcode" });
  await expect(barcode.getByRole("button", { name: "Close" })).toBeFocused();
  await barcode.getByRole("button", { name: "Log spend" }).click();
  await expect(page.getByLabel("Amount")).toBeFocused();
  await expect(page).toHaveTitle("Coles · Tally");
  await page.goBack();
  await expect(barcode.getByRole("button", { name: "Log spend" })).toBeFocused();
  await page.goBack();
  await expect(opener).toBeFocused();
  await expect(page).toHaveTitle("Coles · Tally");
});

test("signed-out pages are named, and signing out moves focus to the sign-in page", async ({ page }) => {
  await signUp(page, "Cy");
  await page.goto("/settings", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(`${BASE}/signin`);
  await arrivedAt(page, "Sign in", "Sign in · Tally");
  await page.goto("/link/not-a-real-token", { waitUntil: "networkidle" });
  await expect(page).toHaveTitle("Add this device · Tally");
});

for (const from of ["the card's page", "the full-screen barcode"]) {
  test(`Enter saves the amount once, from ${from}`, async ({ page }) => {
    const { walletId } = await signUp(page, "Deb");
    const id = await addCard(page, walletId, "Coles");
    await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    if (from === "the full-screen barcode") await page.getByRole("button", { name: "Show barcode full screen" }).click();
    const log = page.getByRole("button", { name: "Log spend" }).last();
    await log.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: "Log spend" });
    await expect(page.getByLabel("Amount")).toBeFocused();

    // Nothing typed, then nothing worth saving.
    await page.keyboard.press("Enter");
    await page.keyboard.type("0");
    await page.keyboard.press("Enter");
    await expect(sheet).toBeVisible();
    // On a key of the pad, Enter types it.
    await page.getByRole("button", { name: "1", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Amount")).toHaveText("$1");
    await expect(sheet).toBeVisible();

    // After a mouse click on one, Enter is the sheet's: nothing is typed twice.
    await page.getByRole("button", { name: "Delete last digit" }).click();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Amount")).toHaveText("$0");
    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.keyboard.type(".4");
    await page.getByRole("button", { name: "0", exact: true }).click();
    await expect(page.getByLabel("Amount")).toHaveText("$12.40");
    // Held down, then pressed again: one spend, and the sheet stays shut.
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("balance")).toHaveText("$37.60");
    await expect(page.getByText("−$12.40 · $37.60 left")).toBeVisible();
  });
}

test("after a click on Whole balance, Enter saves what the amount says", async ({ page }) => {
  const { walletId } = await signUp(page, "Fin");
  const id = await addCard(page, walletId, "Coles");
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  const sheet = page.getByRole("dialog", { name: "Log spend" });
  const amount = page.getByLabel("Amount");
  const whole = page.getByRole("button", { name: "Whole balance" });

  // A changed amount is the one saved, and the whole balance never comes back over it.
  await page.getByRole("button", { name: "Log spend" }).click();
  await whole.click();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveText("$50");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("12.40");
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("balance")).toHaveText("$37.60");

  // From the keyboard the button is pressed as any other, and keeps focus.
  await page.getByRole("button", { name: "Log spend" }).click();
  for (const key of ["Enter", "Space"]) {
    await whole.focus();
    await page.keyboard.press(key);
    await expect(amount).toHaveText("$37.60");
    await expect(whole).toBeFocused();
    await page.keyboard.press("Backspace");
    await expect(amount).toHaveText("$37.6");
  }

  // Unchanged.
  await whole.click();
  await page.keyboard.press("Enter");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("balance")).toHaveText("$0.00");
});

const enlarge = (page: Page, percent = 200) =>
  page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);

/**
 * No words run off the screen, out of their button, past an edge that hides
 * them or into an ellipsis, on the page or on the dialog over it.
 */
async function expectAllReadable(page: Page, what: string) {
  const faults = () =>
    page.evaluate(() => {
      const root = [...document.querySelectorAll('[role="dialog"]')].at(-1) ?? document.body;
      const screen = document.documentElement.clientWidth;
      const found = new Set<string>();
      if (document.documentElement.scrollWidth > screen) found.add(`the page is ${document.documentElement.scrollWidth}px wide`);
      for (const control of root.querySelectorAll("button, a, input:not(.sr-only), [role=radio], [role=combobox]")) {
        const { left, right } = control.getBoundingClientRect();
        if (left < 0 || right > screen + 0.5) found.add(`"${control.getAttribute("aria-label") ?? control.textContent}" is off the side`);
      }
      const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const words = texts.currentNode.textContent?.trim();
        const parent = texts.currentNode.parentElement;
        if (!words || parent === null || parent.closest(".sr-only, script, style, option") !== null) continue;
        const range = document.createRange();
        range.selectNodeContents(texts.currentNode);
        for (const line of range.getClientRects()) {
          for (let el: Element | null = parent; el !== null && el !== root; el = el.parentElement) {
            const { overflowX, overflowY } = getComputedStyle(el);
            const control = el.matches("button, a, label, [role=radio]");
            const box = el.getBoundingClientRect();
            const across = line.left < box.left - 1 || line.right > box.right + 1;
            // Not where the rest can be scrolled to, as in a sheet.
            const down = line.top < box.top - 3 || line.bottom > box.bottom + 3;
            if ((across && (control || overflowX !== "visible")) || (down && (control || overflowY === "hidden"))) found.add(`"${words}" doesn't fit`);
          }
          if (line.left < 0 || line.right > screen + 0.5) found.add(`"${words}" is off the side`);
        }
      }
      return [...found];
    });
  // Polled, because a dialog or a sync can still be arriving.
  await expect.poll(faults, { message: what }).toEqual([]);
}

/** Cards that are hard to fit: long names, long amounts, every badge, and two wallets so that each row names its own. */
async function hardCards(page: Page, walletId: string) {
  const second = "Holiday savings with Nanna";
  await newWallet(page, second);
  const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const secondId = await page.evaluate(async (first) => (await window.__tally.serverSnapshot()).wallets.find(({ id }) => id !== first)!.id, walletId);
  const make = (card: Parameters<typeof window.__tally.createCard>[0]) => page.evaluate((input) => window.__tally.createCard(input), card);
  const dan = await make({
    walletId,
    merchant: "Dan Murphy's",
    label: "Birthday from Mum",
    balanceCents: 5000,
    number: NUMBER,
    pin: "8642",
    expiresOn: inDays(12),
    balanceUrl: "https://shop.example/balance",
  });
  await make({
    walletId: secondId,
    merchant: "The Good Guys Discount Warehouses",
    label: "Christmas from everyone",
    balanceCents: 1234567,
    expiresOn: inDays(5),
  });
  const hoyts = await make({ walletId, merchant: "Hoyts", balanceCents: 1000 });
  await page.evaluate(() => window.__tally.syncNow());
  await page.evaluate((cardId) => window.__tally.logEntry({ cardId, kind: "spend", amountCents: 251_000 }), hoyts.id);
  return dan.id;
}

const CARD_ROWS = "main section ul li a";

for (const percent of [150, 200]) {
  test(`with text at ${percent}%, Home gives every card its whole name, balance and labels`, async ({ page }) => {
    const { walletId } = await signUp(page, "Gus");
    await hardCards(page, walletId);
    await page.goto("/", { waitUntil: "networkidle" });
    await enlarge(page, percent);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await expectAllReadable(page, `Home at ${width}px`);
      // An amount on two lines, or under the next card, reads as another amount.
      for (const [name, amount] of [
        ["Dan Murphy's", "$50.00"],
        ["The Good Guys", "$12,345.67"],
        ["Hoyts", "−$2,500.00"],
      ] as const) {
        const box = await page
          .locator(CARD_ROWS, { hasText: name })
          .getByText(amount, { exact: true })
          .evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const next = el.closest("li")?.nextElementSibling?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY;
            return { lines: range.getClientRects().length, clear: range.getBoundingClientRect().bottom <= next };
          });
        expect(box.lines, amount).toBe(1);
        expect(box.clear, `${amount} is clear of the next card at ${width}px`).toBe(true);
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel("Search cards").fill("good");
    await expect(page.getByRole("heading", { name: "Results" })).toBeVisible();
    await expectAllReadable(page, "search results");
  });

  test(`with text at ${percent}%, a card's page, its sheets and its questions fit the screen`, async ({ page }) => {
    const { walletId } = await signUp(page, "Hal");
    const id = await hardCards(page, walletId);
    await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await expectAllReadable(page, "the card's page");
    for (const [opener, dialog] of [
      ["Log spend", "Log spend"],
      ["Top up", "Top up"],
      ["Check balance", "Check balance"],
      ["Delete card", "Delete Dan Murphy's (Birthday from Mum)?"],
      ["Move to another wallet", "Move Dan Murphy's"],
      ["Undo starting balance of $50.00", "Undo the starting balance?"],
    ] as const) {
      await page.getByRole("button", { name: opener, exact: true }).click();
      await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
      await expectAllReadable(page, dialog);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  });

  test(`with text at ${percent}%, Add card, Edit card and Settings fit the screen, and the choices still work`, async ({ page }) => {
    const { walletId } = await signUp(page, "Ivy");
    const id = await hardCards(page, walletId);
    await page.goto("/cards/new", { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await page.getByLabel(/^Card number/).fill(NUMBER);
    await page.getByRole("radio", { name: "None" }).click();
    await page.getByRole("radio", { name: "Not sure" }).click();
    await expect(page.getByRole("radio", { name: "Not sure" })).toHaveAttribute("aria-checked", "true");
    await expectAllReadable(page, "Add card");
    await page.goto(`/cards/${id}/edit`, { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await expectAllReadable(page, "Edit card");

    await page.goto("/activity", { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await expectAllReadable(page, "Activity");

    await page.goto("/settings", { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await expectAllReadable(page, "Settings");
    await page.getByRole("radio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    for (const [link, question] of [
      [/^Devices/, "Sign out my other devices"],
      [/^Home/, "Delete wallet"],
    ] as const) {
      await page.goto("/settings", { waitUntil: "networkidle" });
      await page.getByRole("link", { name: link }).click();
      await enlarge(page, percent);
      if (question === "Delete wallet") {
        await page.getByRole("button", { name: "Invite someone" }).click();
        await expect(page.getByRole("button", { name: "Revoke" })).toBeVisible();
      }
      await expectAllReadable(page, `behind Settings, before ${question}`);
      await page.getByRole("button", { name: question }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expectAllReadable(page, question);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    await page.goto("/settings", { waitUntil: "networkidle" });
    await enlarge(page, percent);
    await page.getByRole("button", { name: /^Rename your name/ }).click();
    await expectAllReadable(page, "Settings, renaming");
  });
}

test("with ordinary text, a phone keeps names beside balances and choices in one row", async ({ page }) => {
  const { walletId } = await signUp(page, "Jan");
  const id = await hardCards(page, walletId);
  const tops = (items: Locator) => items.evaluateAll((all) => new Set(all.map((el) => el.getBoundingClientRect().top)).size);
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/", { waitUntil: "networkidle" });
    for (const name of ["Dan Murphy's", "The Good Guys", "Hoyts"]) {
      const row = page.locator(CARD_ROWS, { hasText: name });
      const names = (await row.locator(":scope > span").first().boundingBox())!;
      const money = (await row.locator(":scope > span").last().boundingBox())!;
      expect(money.x, `${name} at ${width}px`).toBeGreaterThanOrEqual(names.x + names.width);
      expect(money.y, `${name} at ${width}px`).toBeLessThan(names.y + names.height);
      // A wallet's long name stays in the row's own half.
      const badge = (await row.getByText(/^(Home|Holiday savings with Nanna)$/).boundingBox())!;
      expect(badge.x + badge.width, `${name}'s wallet at ${width}px`).toBeLessThanOrEqual(names.x + names.width + 1);
    }
    // The label gives way before a short wallet's name does.
    const home = page.locator(CARD_ROWS, { hasText: "Dan Murphy's" }).getByText("Home", { exact: true });
    expect(await home.evaluate((el) => el.scrollWidth <= el.clientWidth), `Home at ${width}px`).toBe(true);
    await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    expect(await tops(page.locator("main").getByRole("button", { name: /^(Top up|Check balance)$/ })), `card at ${width}px`).toBe(1);
    await page.goto("/cards/new", { waitUntil: "networkidle" });
    await page.getByLabel(/^Card number/).fill(NUMBER);
    expect(await tops(page.getByRole("radiogroup", { name: "Barcode" }).getByRole("radio")), `barcodes at ${width}px`).toBe(1);
    expect(await tops(page.getByRole("radiogroup", { name: "Expiry" }).getByRole("radio")), `expiry at ${width}px`).toBe(1);
    // The wallet choice is a 44px target (spec §10).
    expect((await page.getByRole("combobox", { name: "Wallet" }).boundingBox())!.height, `wallet at ${width}px`).toBeGreaterThanOrEqual(44);
    await page.goto("/settings", { waitUntil: "networkidle" });
    expect(await tops(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio")), `theme at ${width}px`).toBe(1);
  }
});

test.describe("with text at 200%", () => {
  /** Every one of these inside the screen's width, none over another. */
  async function expectApart(items: Locator) {
    const boxes = await items.evaluateAll((all) =>
      all.map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent, ...(el.getBoundingClientRect().toJSON() as DOMRect) }))
    );
    expect(boxes.length).toBeGreaterThan(1);
    for (const [i, a] of boxes.entries()) {
      expect(a.left, `${a.name} starts on the screen`).toBeGreaterThanOrEqual(0);
      expect(a.right, `${a.name} ends on the screen`).toBeLessThanOrEqual(390);
      for (const b of boxes.slice(i + 1)) {
        const over = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        expect(over, `${a.name} over ${b.name}`).toBe(false);
      }
    }
  }
  /** The amount's own words, measured, are inside the screen's side margins. */
  async function expectWhole(amount: Locator) {
    const edges = await amount.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const rects = range.getClientRects();
      return { lines: rects.length, left: rects[0]!.left, right: rects[0]!.right };
    });
    expect(edges.lines).toBe(1);
    expect(edges.left).toBeGreaterThanOrEqual(0);
    expect(edges.right).toBeLessThanOrEqual(390);
  }

  test("the balance is whole, and the sheet's keys and buttons stay on it and apart", async ({ page }) => {
    const { walletId } = await signUp(page, "Eve");
    const id = await addCard(page, walletId, "Coles", 123450);
    await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
    await enlarge(page);
    await expect(page.getByTestId("balance")).toHaveText("$1,234.50");
    await expectWhole(page.getByTestId("balance"));

    await page.getByRole("button", { name: "Show barcode full screen" }).click();
    const barcode = page.getByRole("dialog", { name: "Coles barcode" });
    await expectApart(barcode.getByText("$1,234.50").or(barcode.getByRole("button", { name: "Close" })));

    await barcode.getByRole("button", { name: "Log spend" }).click();
    const sheet = page.getByRole("dialog", { name: "Log spend" });
    await page.keyboard.type("1234567.89");
    await expectWhole(page.getByLabel("Amount"));
    await expectApart(sheet.getByRole("group", { name: "Keypad" }).getByRole("button"));
    await expectApart(sheet.getByRole("button", { name: /^(Cancel|Save)$/ }));
  });
});
