// The commands a person runs on the server (docs/spec.md §7.6), as built,
// against the built server. A backup is proven the only way that counts: by
// restoring it into an empty folder, starting Tally on that, and reading a
// card back. Then the admin, with every device lost, gets in with `device-link`.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { addAuthenticator, expect, test } from "./fixtures";

const PORT = 9980;
const ORIGIN = `http://localhost:${PORT}`;
const ROOT = join(import.meta.dirname, "..");
const KEY = "bkY5E/117FQKpEq2zD8ihgxakBuEqagIbL2m5Fe1GVw=";
const SETUP = "server-commands-setup-token-0123456789";
const NUMBER = "6280001234567890";
const PIN = "8642";
const PHOTO = [0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode("THE-FRONT-OF-THE-CARD"), 0xff, 0xd9];

const env = (dataDir: string) => ({
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "",
  PORT: String(PORT),
  DATA_DIR: dataDir,
  TALLY_PUBLIC_URL: ORIGIN,
  TALLY_SECRET_KEY: KEY,
  TALLY_SETUP_TOKEN: SETUP,
});

type Server = { log: () => string; stop: () => Promise<void> };

async function startServer(dataDir: string): Promise<Server> {
  let log = "";
  const child: ChildProcess = spawn("bun", ["--no-env-file", "run", ".output/server/index.mjs"], { cwd: ROOT, env: env(dataDir) });
  child.stdout?.on("data", (chunk) => (log += String(chunk)));
  child.stderr?.on("data", (chunk) => (log += String(chunk)));
  const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
  await expect.poll(async () => (await fetch(`${ORIGIN}/api/health`).catch(() => null))?.ok ?? false, { timeout: 15_000 }).toBe(true);
  return {
    log: () => log,
    stop: async () => {
      child.kill();
      await exited;
    },
  };
}

/** Run a command beside the server, its standard output going to `file`, as a shell's `>` would. */
async function command(name: string, dataDir: string, file: string): Promise<{ code: number | null; stderr: string }> {
  const out = openSync(file, "wx", 0o600);
  try {
    const child = spawn("bun", ["--no-env-file", ".output/cli.mjs", name], { cwd: ROOT, env: env(dataDir), stdio: ["ignore", out, "pipe"] });
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr += String(chunk)));
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    return { code, stderr };
  } finally {
    closeSync(out);
  }
}

const serverEntries = (page: Page) => page.evaluate(async () => (await window.__tally.serverSnapshot()).entries);
const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);

test.describe("backing up, restoring, and getting back in", () => {
  // The server goes away between the backup and the restore, and a used link is refused with a 404.
  test.use({ allowedErrors: [[/ERR_CONNECTION/, /Failed to fetch/, /status of 404/], { scope: "test" }] });

  test("a backup taken while spends arrive is restored, read, and re-entered by an admin with no devices", async ({ page, browser }) => {
    test.setTimeout(90_000);
    const work = mkdtempSync(join(tmpdir(), "tally-commands-"));
    const original = join(work, "original");
    mkdirSync(original);
    let server = await startServer(original);
    try {
      // An instance with a card, its PIN and photo, a spend, and a spend undone.
      await addAuthenticator(page);
      await page.goto(`${ORIGIN}/setup?token=${SETUP}`, { waitUntil: "networkidle" });
      await page.getByLabel("Your name").fill("Ann");
      await page.getByRole("button", { name: "Create passkey" }).click();
      await expect(page).toHaveURL(`${ORIGIN}/`);
      const { cardId, photoId } = await page.evaluate(
        async ({ number, pin, photo }) => {
          const snapshot = await window.__tally.serverSnapshot();
          const card = await window.__tally.createCard({ walletId: snapshot.wallets[0]!.id, merchant: "Myer", number, pin, balanceCents: 5000 });
          const form = new FormData();
          form.set("side", "front");
          form.set("file", new Blob([new Uint8Array(photo)], { type: "image/jpeg" }), "photo");
          const uploaded = await fetch(`/api/cards/${card.id}/photos`, { method: "POST", body: form });
          return { cardId: card.id, photoId: ((await uploaded.json()) as { photos: { id: string }[] }).photos[0]!.id };
        },
        { number: NUMBER, pin: PIN, photo: PHOTO }
      );
      await page.evaluate(() => window.__tally.syncNow());
      await page.goto(`${ORIGIN}/cards/${cardId}`, { waitUntil: "networkidle" });
      for (const digit of ["7", "5"]) {
        await page.getByRole("button", { name: "Log spend" }).click();
        await page.getByRole("button", { name: digit, exact: true }).click();
        await page.getByRole("button", { name: "Save" }).click();
      }
      await page.getByRole("button", { name: "Undo", exact: true }).click();
      await page.evaluate(() => window.__tally.syncNow());
      await expect.poll(async () => (await serverEntries(page)).length).toBe(4);
      const before = await serverEntries(page);
      // A copy of tally.db alone would miss these: they are still in the write-ahead log.
      expect(statSync(join(original, "tally.db-wal")).size).toBeGreaterThan(0);

      // Spends keep arriving from the phone for as long as the backup runs.
      await page.evaluate((id) => {
        const load = { stop: false, done: Promise.resolve() };
        (window as unknown as { load: typeof load }).load = load;
        load.done = (async () => {
          while (!load.stop) {
            await window.__tally.logEntry({ cardId: id, kind: "spend", amountCents: 1 });
            await window.__tally.syncNow();
          }
        })();
      }, cardId);
      await expect.poll(async () => (await serverEntries(page)).length).toBeGreaterThan(5);
      const archive = join(work, "backup.tar");
      const backup = await command("backup", original, archive);
      await page.evaluate(async () => {
        const { load } = window as unknown as { load: { stop: boolean; done: Promise<void> } };
        load.stop = true;
        await load.done;
        await window.__tally.syncNow();
      });
      expect(backup).toMatchObject({ code: 0 });
      expect(backup.stderr).toContain("Backed up 1 card, 1 photo.");
      // The running server shows the admin the backup another process made.
      await page.goto(`${ORIGIN}/settings/server`, { waitUntil: "networkidle" });
      const today = await page.evaluate(() => {
        const now = new Date();
        const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][now.getMonth()];
        return `${now.getDate()} ${month} ${now.getFullYear()}`;
      });
      await expect(page.getByRole("region", { name: "Backups" })).toContainText(`Last backup${today}`);
      // No spend was refused or left behind because of it.
      expect(await page.evaluate(() => window.__tally.state().outbox.length)).toBe(0);
      const after = await serverEntries(page);
      expect(server.log()).not.toMatch(/SQLITE_BUSY|database is locked/);

      // The machine is lost, and with it everything but the archive and the key.
      await server.stop();
      rmSync(original, { recursive: true });
      await page.context().clearCookies();
      const restored = join(work, "restored");
      mkdirSync(restored);
      expect(spawnSync("tar", ["-xf", archive, "-C", restored]).status).toBe(0);
      server = await startServer(join(restored, "data"));
      expect(server.log()).not.toContain("/setup?token=");

      // The passkey made before the backup signs in.
      await page.goto(`${ORIGIN}/signin`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Sign in with a passkey" }).click();
      await expect(page).toHaveURL(`${ORIGIN}/`);

      // The history is one the original really had: all from before the backup, and nothing that never was.
      const entries = await serverEntries(page);
      expect(entries).toEqual(expect.arrayContaining(before));
      expect([...after].filter((entry) => entries.some(({ id }) => id === entry.id)).sort(byId)).toEqual([...entries].sort(byId));

      // The number, the balance, the photo and the PIN.
      const [card] = await page.evaluate(async () => (await window.__tally.serverSnapshot()).cards);
      expect(card).toMatchObject({ merchant: "Myer", number: NUMBER, hasPin: true });
      await page.evaluate(() => window.__tally.syncNow());
      await page.goto(`${ORIGIN}/cards/${cardId}`, { waitUntil: "networkidle" });
      const pennies = entries.filter((entry) => entry.amountCents === 1).length;
      await expect(page.getByTestId("balance")).toHaveText(`$${((5000 - 700 - pennies) / 100).toFixed(2)}`);
      expect(await page.evaluate(async (id) => [...new Uint8Array(await (await fetch(`/api/photos/${id}`)).arrayBuffer())], photoId)).toEqual(PHOTO);
      await page.getByRole("button", { name: "Reveal PIN" }).click();
      await expect(page.getByLabel("PIN", { exact: true })).toHaveText(PIN);

      // Every device lost: a link made on the server lets a new one in, once.
      const printed = join(work, "link.txt");
      expect(await command("device-link", join(restored, "data"), printed)).toEqual({ code: 0, stderr: "" });
      const link = /http:\S+\/link\/\S+/.exec(readFileSync(printed, "utf8"))![0];
      expect(server.log()).not.toContain(link);
      for (const attempt of ["first", "second"]) {
        const context = await browser.newContext({ ...devices["Pixel 7"] });
        const phone = await context.newPage();
        await addAuthenticator(phone);
        await phone.goto(link, { waitUntil: "networkidle" });
        await phone.getByRole("button", { name: "Create passkey" }).click();
        if (attempt === "first") {
          await expect(phone).toHaveURL(`${ORIGIN}/`);
          await expect(phone.getByRole("link", { name: /Myer/ })).toBeVisible();
          await phone.goto(`${ORIGIN}/settings/server`, { waitUntil: "networkidle" });
          await expect(phone.getByRole("heading", { level: 1, name: "People and backups" })).toBeVisible();
          // The backup was made before it could be recorded, so the restored copy knows of none.
          await expect(phone.getByRole("region", { name: "Backups" })).toContainText("None recorded with this data.");
        } else {
          await expect(phone.getByRole("alert")).toHaveText("This link has expired or has already been used.");
        }
        await context.close();
      }
    } finally {
      await server.stop();
      rmSync(work, { recursive: true, force: true });
    }
  });
});
