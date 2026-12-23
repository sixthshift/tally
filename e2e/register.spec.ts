// Paying from the full-screen barcode (docs/spec.md §3.3), on the phone sizes
// it has to fit: what's on it, that nothing crowds the barcode, a spend logged
// from it with and without a signal, and the PIN shown there. Files run in
// name order, and journeys.spec.ts needs a server nobody has joined yet.
import type { Page } from "@playwright/test";
import { expect, signUp, test } from "./fixtures";

const NUMBER = "6280001234567890123";

test.use({ viewport: { width: 390, height: 844 } });

/** A fresh person with one $50 card, on its page. */
async function openCard(page: Page, name: string, fields: Record<string, unknown> = {}): Promise<string> {
  const { walletId } = await signUp(page, name);
  const input = { walletId, merchant: "Coles", number: NUMBER, pin: "8642", balanceCents: 5000, ...fields };
  const { id } = await page.evaluate((card) => window.__tally.createCard(card), input);
  await page.evaluate(() => window.__tally.syncNow());
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  return id;
}

const barcode = (page: Page) => page.getByRole("dialog", { name: "Coles barcode" });
const showBarcode = (page: Page) => page.getByRole("button", { name: "Show barcode full screen" }).click();

test("log a spend from the barcode: it closes, the balance drops, and Undo works", async ({ page }) => {
  const id = await openCard(page, "Reg");
  await showBarcode(page);
  await expect(barcode(page)).toContainText("$50.00");
  await barcode(page).getByRole("button", { name: "Log spend" }).tap();

  // Cancelled, even with a bouncy tap: back at the barcode, ready for another scan.
  // The trial click waits for the sheet to stop sliding, so the box is where the button is.
  await page.getByRole("button", { name: "Cancel" }).click({ trial: true });
  const cancel = (await page.getByRole("button", { name: "Cancel" }).boundingBox())!;
  const at = [cancel.x + cancel.width / 2, cancel.y + cancel.height / 2] as const;
  await page.touchscreen.tap(...at);
  await page.waitForTimeout(60);
  await page.touchscreen.tap(...at);
  await expect(page.getByRole("dialog", { name: "Log spend" })).toHaveCount(0);
  const log = barcode(page).getByRole("button", { name: "Log spend" });
  await expect(log).toBeVisible();

  // By keyboard: Escape closes the sheet only, and focus is back on its button.
  await log.press("Enter");
  await expect(page.getByRole("dialog", { name: "Log spend" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Log spend" })).toHaveCount(0);
  await expect(log).toBeFocused();

  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(`/cards/${id}`);
  await expect(page.getByTestId("balance")).toHaveText("$45.00");
  await expect(page.getByText("−$5.00 · $45.00 left")).toBeVisible();
  await expect.poll(async () => (await page.evaluate(() => window.__tally.serverSnapshot())).entries.filter((e) => e.amountCents === 500).length).toBe(1);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByTestId("balance")).toHaveText("$50.00");
});

test("Reveal PIN on the barcode: one check, one history line, and gone from the page once it closes", async ({ page }) => {
  await openCard(page, "Pin");
  await showBarcode(page);
  await barcode(page).getByRole("button", { name: "Reveal PIN" }).click();
  await expect(barcode(page).getByLabel("PIN", { exact: true })).toHaveText("8642");
  // Never in the phone's copy.
  expect(JSON.stringify(await page.evaluate(() => window.__tally.state()))).not.toContain("8642");
  await page.keyboard.press("Escape");
  await expect(barcode(page)).toHaveCount(0);
  await expect(page.getByText("8642")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show barcode full screen" })).toBeFocused();
  await expect(page.getByRole("listitem").filter({ hasText: "PIN revealed by You" })).toHaveCount(1);
});

test.describe("the phone's Back button", () => {
  const sheet = (page: Page) => page.getByRole("dialog", { name: "Log spend" });
  const openSheet = (page: Page) => barcode(page).getByRole("button", { name: "Log spend" }).click();
  /** Reach the card the usual way, so there's a page of Tally's behind it. */
  async function fromHome(page: Page, name: string) {
    const id = await openCard(page, name);
    await page.getByRole("link", { name: "Back" }).click();
    await page.getByRole("link", { name: /Coles/ }).click();
    await expect(page).toHaveURL(`/cards/${id}`);
    return id;
  }

  test("closes the sheet, then the barcode and its PIN, then leaves the card", async ({ page }) => {
    const id = await fromHome(page, "Bak");
    await page.evaluate(() => window.scrollTo(0, 60));
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(0);
    await showBarcode(page);
    await barcode(page).getByRole("button", { name: "Reveal PIN" }).click();
    await expect(barcode(page).getByText("8642")).toBeVisible();
    await openSheet(page);
    await page.goBack();
    await expect(sheet(page)).toHaveCount(0);
    await expect(barcode(page).getByRole("button", { name: "Log spend" })).toBeFocused();
    await expect(barcode(page).getByText("8642")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(`/cards/${id}`);
    await expect(page.getByText("8642")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show barcode full screen" })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    await page.goBack();
    await expect(page).toHaveURL("/");
    // The page is live again: not inert, and it scrolls.
    await page.getByRole("link", { name: /Coles/ }).click();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  });

  test("closes the barcode on a card opened straight from a link", async ({ page }) => {
    const id = await openCard(page, "Lnk");
    await showBarcode(page);
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(`/cards/${id}`);
  });

  test("needs one press to leave after Close, Escape, Save, a reload, or Forward", async ({ page }) => {
    await fromHome(page, "One");
    const leaves = async (how: string) => {
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => history.state.layers ?? 0), how).toBe(0);
      await page.goBack();
      await expect(page, how).toHaveURL("/");
      await page.getByRole("link", { name: /Coles/ }).click();
      await expect(page.getByTestId("balance")).toBeVisible();
    };
    await showBarcode(page);
    await barcode(page).getByRole("button", { name: "Close" }).click();
    await leaves("Close");

    await showBarcode(page);
    await openSheet(page);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await leaves("Escape");

    await showBarcode(page);
    await openSheet(page);
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await leaves("Save");

    await showBarcode(page);
    await page.reload({ waitUntil: "networkidle" });
    await leaves("reload");

    await showBarcode(page);
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.goForward();
    await leaves("Forward");
  });

  test("keeps up with quick presses, and with opening again at once", async ({ page }) => {
    const id = await fromHome(page, "Qck");
    await showBarcode(page);
    await openSheet(page);
    await page.evaluate(() => {
      history.back();
      setTimeout(() => history.back(), 30);
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(`/cards/${id}`);

    // Closed and opened again before the browser has finished going back.
    await showBarcode(page);
    await barcode(page)
      .getByRole("button", { name: "Close" })
      .evaluate((close: HTMLElement) => {
        close.click();
        document.querySelector<HTMLElement>("[aria-label='Show barcode full screen']")!.click();
      });
    await page.waitForTimeout(300);
    await expect(barcode(page)).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(`/cards/${id}`);
  });
});

test.describe("a toast showing when the barcode opens", () => {
  test.use({ allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

  test("waits off the screen at every size, and its warning and Undo are there when the barcode closes", async ({ page, context }) => {
    await openCard(page, "Tst", { barcode: "qr" });
    await context.setOffline(true);
    // The phone's storage refuses, so the toast is the one that must not be missed.
    await page.evaluate(() => {
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<typeof transaction>) {
        if (args[1] === "readwrite") throw new DOMException("Full", "QuotaExceededError");
        return transaction.apply(this, args);
      };
    });
    await page.getByRole("button", { name: "Log spend" }).first().click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    const warning = page.getByText("Not saved on this device yet.");
    await expect(warning).toBeVisible();

    await showBarcode(page);
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [844, 390],
      [568, 320],
    ] as const) {
      await page.setViewportSize({ width, height });
      expect((await measure(page)).covered, `${width}x${height}`).toBe(0);
      await expect(warning).toHaveCount(0);
    }
    // Longer than Undo's eight seconds: they start again once it can be pressed.
    await page.waitForTimeout(9000);
    await barcode(page).getByRole("button", { name: "Close" }).click();
    await expect(warning).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByTestId("balance")).toHaveText("$50.00");
  });
});

test.describe("offline", () => {
  test.use({ allowedErrors: [[/ERR_INTERNET_DISCONNECTED/, /Failed to fetch/], { scope: "test" }] });

  test("with no signal the spend still logs from the barcode, and the PIN row says why it can't", async ({ page, context }) => {
    await openCard(page, "Off");
    await context.setOffline(true);
    await showBarcode(page);
    await expect(barcode(page)).toContainText("Can't be shown offline");
    await expect(barcode(page).getByRole("button", { name: "Reveal PIN" })).toBeDisabled();
    await barcode(page).getByRole("button", { name: "Log spend" }).click();
    await page.getByRole("button", { name: "5", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByTestId("balance")).toHaveText("$45.00");
    await expect(page.getByRole("listitem").filter({ hasText: "Waiting to send" })).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(page.getByTestId("balance")).toHaveText("$50.00");
  });
});

/** What a scanner sees: how wide the drawing is, and whether anything needs scrolling or lies over it. */
async function measure(page: Page) {
  return barcode(page).evaluate((dialog) => {
    const svg = dialog.querySelector<SVGSVGElement>("svg[role=img]")!;
    const box = svg.getBoundingClientRect();
    const { width, height } = svg.viewBox.baseVal;
    const scale = Math.min(box.width / width, box.height / height);
    const drawn = {
      left: box.x + (box.width - width * scale) / 2,
      top: box.y + (box.height - height * scale) / 2,
      width: width * scale,
      height: height * scale,
    };
    let covered = 0;
    for (let i = 0; i <= 10; i++)
      for (let j = 0; j <= 10; j++) {
        const hit = document.elementFromPoint(drawn.left + 1 + ((drawn.width - 2) * i) / 10, drawn.top + 1 + ((drawn.height - 2) * j) / 10);
        if (hit === null || !svg.contains(hit)) covered += 1;
      }
    return { width: Math.round(drawn.width), covered, scrolls: dialog.scrollHeight > dialog.clientHeight || dialog.scrollWidth > dialog.clientWidth };
  });
}

// The least width each drawing may have: what it had before the controls joined it, or for a QR about what each size can give it.
for (const [format, sizes] of [
  ["code128", { "390x844": 358, "375x667": 343, "320x568": 288, "844x390": 448, "667x375": 399, "568x320": 221 }],
  ["qr", { "390x844": 358, "375x667": 300, "320x568": 260, "844x390": 138, "667x375": 123, "568x320": 68 }],
] as const) {
  test(`${format}: a 19-digit number and a PIN fit every phone, and the barcode keeps its width`, async ({ page }) => {
    await openCard(page, "Fit", { barcode: format });
    for (const [size, least] of Object.entries(sizes)) {
      const [width = 0, height = 0] = size.split("x").map(Number);
      await page.setViewportSize({ width, height });
      await showBarcode(page);
      const seen = await measure(page);
      expect(seen, size).toMatchObject({ covered: 0, scrolls: false });
      expect(seen.width, size).toBeGreaterThanOrEqual(least);
      if (size === "375x667" || size === "568x320") {
        // Revealing the PIN mustn't push anything off, or shrink what's being scanned.
        await barcode(page).getByRole("button", { name: "Reveal PIN" }).click();
        await expect(barcode(page).getByText("8642")).toBeVisible();
        expect(await measure(page), `${size}, PIN shown`).toEqual(seen);
        await barcode(page).getByRole("button", { name: "Hide" }).click();
      }
      for (const name of ["Close", "Reveal PIN", "Log spend"]) {
        const box = (await barcode(page).getByRole("button", { name }).boundingBox())!;
        expect(box.height, `${name} at ${size}`).toBeGreaterThanOrEqual(44);
      }
      await page.keyboard.press("Escape");
    }
  });
}

test("the controls stay dark on white in dark mode", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openCard(page, "Drk");
  await showBarcode(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  // Lightness of the words, 0 to 255: well below mid-grey on a white screen.
  const lightness = (el: Element) => {
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    context.fillStyle = getComputedStyle(el).color;
    context.fillRect(0, 0, 1, 1);
    return Math.max(...context.getImageData(0, 0, 1, 1).data.slice(0, 3));
  };
  for (const words of [barcode(page).getByText("PIN", { exact: true }), barcode(page).getByRole("button", { name: "Reveal PIN" })])
    expect(await words.evaluate(lightness)).toBeLessThan(110);
});

test("a grouped number breaks only between groups, and a long value wraps", async ({ page }) => {
  await openCard(page, "Grp");
  await page.setViewportSize({ width: 320, height: 568 });
  /** Whether any group of `text` is drawn on two lines, and whether its element overflows. */
  const broken = (scope: ReturnType<Page["locator"]>, text: string) =>
    scope.getByText(text).evaluate((el, value) => {
      const node = [...el.childNodes].find((child) => child.textContent?.includes(value))!;
      const start = node.textContent!.indexOf(value);
      let at = start;
      const split = value.split(" ").some((group) => {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + group.length);
        at += group.length + 1;
        return new Set([...range.getClientRects()].map((rect) => rect.top)).size > 1;
      });
      return { split, overflows: el.scrollWidth > el.clientWidth };
    }, text);
  const grouped = "6280 0012 3456 7890 123";
  expect(await broken(page.locator("main"), grouped)).toEqual({ split: false, overflows: false });
  await showBarcode(page);
  expect(await broken(barcode(page), grouped)).toEqual({ split: false, overflows: false });

  const link = "https://gift.example.com/r/abcdefghijklmnopqrstuvwxyz0123456789a";
  expect(link.length).toBe(64);
  await page.keyboard.press("Escape");
  const id = await page.evaluate(async (number) => {
    const walletId = (await window.__tally.serverSnapshot()).wallets[0]!.id;
    const made = await window.__tally.createCard({ walletId, merchant: "Coles", number, barcode: "qr", balanceCents: 100 });
    await window.__tally.syncNow();
    return made.id;
  }, link);
  await page.goto(`/cards/${id}`, { waitUntil: "networkidle" });
  expect((await broken(page.locator("main"), link)).overflows).toBe(false);
  await showBarcode(page);
  expect((await broken(barcode(page), link)).overflows).toBe(false);
});

test.describe("an edit whose reply is lost", () => {
  test.use({ allowedErrors: [[/ERR_FAILED/, /Failed to fetch/], { scope: "test" }] });

  test("changing the label back and saving puts it back on the server", async ({ page }) => {
    const id = await openCard(page, "Edi", { label: "Old" });
    await page.goto(`/cards/${id}/edit`, { waitUntil: "networkidle" });
    const label = page.getByLabel("Label", { exact: true });
    const onServer = () => page.evaluate(async () => (await window.__tally.serverSnapshot()).cards[0]!.label);

    let lost = 0;
    await page.route("**/_serverFn/**", async (route) => {
      if (lost > 0 || !(route.request().postData() ?? "").includes("New label")) return route.fallback();
      lost += 1;
      await route.fetch();
      await route.abort();
    });
    await label.fill("New label");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Can't reach Tally\. Check/)).toBeVisible();
    expect(lost).toBe(1);
    expect(await onServer()).toBe("New label");

    await label.fill("Old");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(`/cards/${id}`);
    expect(await onServer()).toBe("Old");
  });

  test("a label someone else has set since is left alone when yours never arrived", async ({ page }) => {
    const id = await openCard(page, "Oth", { label: "Old" });
    await page.goto(`/cards/${id}/edit`, { waitUntil: "networkidle" });
    const label = page.getByLabel("Label", { exact: true });
    let request: { url: string; headers: Record<string, string>; body: string } | undefined;
    await page.route("**/_serverFn/**", async (route) => {
      const body = route.request().postData() ?? "";
      if (request !== undefined || !body.includes("New label")) return route.fallback();
      request = { url: route.request().url(), headers: route.request().headers(), body };
      await route.abort();
    });
    await label.fill("New label");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText(/Can't reach Tally\. Check/)).toBeVisible();

    // The same call from elsewhere, with another label.
    const { url, headers, body } = request!;
    const theirs = await page.request.post(url, { headers, data: body.replace("New label", "Theirs") });
    expect(theirs.ok()).toBe(true);

    await label.fill("Old");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(`/cards/${id}`);
    expect(await page.evaluate(async () => (await window.__tally.serverSnapshot()).cards[0]!.label)).toBe("Theirs");
    await expect(page.getByText("Theirs", { exact: true })).toBeVisible();
  });
});
