// `backup` (docs/spec.md §7.6): run in a second process against a live
// database this process has open. e2e/server-commands.spec.ts restores one
// and starts the built server on it.
import { Database } from "bun:sqlite";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { stageBackup } from "../../src/cli/backup";
import photoRepo from "../../src/db/models/photo/repo";
import { handlePhotoGet, handlePhotoUpload } from "../../src/server/cards/photos";
import { closeDb, getDb } from "../../src/server/core/db";
import { decryptBytes, decryptString, encryptBytes } from "../../src/server/crypto";
import { getLastBackup } from "../../src/server/fns/backups";
import { deleteCard, restoreCard } from "../../src/server/fns/cards";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { TEST_KEY, useBuiltCli } from "../helpers/cli";
import { person } from "../helpers/people";
import { asUser, useTempDataDir } from "../helpers/server";
import { addCard, household, jpeg, NUMBER, newEntry, PIN, photoRequest, post, uploadRequest } from "../server/cards/fixtures";

const cli = useBuiltCli();
const data = useTempDataDir();
const OTHER_KEY = Buffer.alloc(32, 7).toString("base64");

let scratch = "";
let temp = "";
beforeEach(() => {
  process.env.TALLY_SECRET_KEY = TEST_KEY;
  scratch = mkdtempSync(join(tmpdir(), "tally-backup-test-"));
  temp = join(scratch, "tmp");
  mkdirSync(temp);
});
afterEach(() => {
  delete process.env.TALLY_SECRET_KEY;
  rmSync(scratch, { recursive: true, force: true });
});

const env = (overrides: Record<string, string> = {}) => ({ DATA_DIR: data.dir, TALLY_SECRET_KEY: TEST_KEY, TMPDIR: temp, ...overrides });

async function upload(cookie: string, cardId: string, side: string, marker: string): Promise<string> {
  const response = await handlePhotoUpload(uploadRequest(cookie, cardId, side, jpeg(marker)), cardId);
  expect(response.status).toBe(201);
  const card = (await response.json()) as { photos: { id: string; side: string }[] };
  return card.photos.find((photo) => photo.side === side)!.id;
}

/** One card with a number, a PIN, a photo and two entries. */
async function populated() {
  const { ann } = await household();
  const card = await addCard(ann);
  const photoId = await upload(ann.cookie, card.id, "front", "FRONT-PLAINTEXT");
  const spend = newEntry(card.id);
  await post(ann.cookie, [spend, newEntry(card.id, { kind: "void", amountCents: 0, refEntryId: spend.id })]);
  return { ann, card, photoId };
}

function unpack(archive: Buffer): string {
  const file = join(scratch, "backup.tar");
  const into = join(scratch, "restored");
  writeFileSync(file, archive);
  mkdirSync(into);
  const tar = spawnSync("tar", ["-xpf", file, "-C", into], { encoding: "utf8" });
  expect(tar.status, tar.stderr).toBe(0);
  return join(into, "data");
}

const everyEntry = (db: Database) => db.query("SELECT * FROM entry ORDER BY id").all();

describe("backup", () => {
  test("holds the database, recent writes included, and the photos it names, still encrypted", async () => {
    const { photoId } = await populated();
    writeFileSync(join(data.dir, "photos", "left-over.tmp"), "half an upload");
    // What a plain copy of tally.db would miss.
    expect(statSync(join(data.dir, "tally.db-wal")).size).toBeGreaterThan(0);

    const result = await cli.run(["backup"], env());
    expect(result.stderr).toContain("1 card, 1 photo");
    expect(result.stderr).toMatch(/key is not in it/);
    expect(result.code).toBe(0);

    const restored = unpack(result.stdout);
    expect(readdirSync(restored).sort()).toEqual(["photos", "tally.db"]);
    expect(readdirSync(join(restored, "photos"))).toEqual([photoId]);
    const copy = new Database(join(restored, "tally.db"), { readonly: true });
    expect(everyEntry(copy)).toEqual(everyEntry(getDb()));
    const row = copy.query<{ number_enc: string; pin_enc: string }, []>("SELECT number_enc, pin_enc FROM card").get()!;
    copy.close();
    expect(await decryptString(row.number_enc)).toBe(NUMBER);
    expect(await decryptString(row.pin_enc)).toBe(PIN);
    expect(await decryptBytes(new Uint8Array(readFileSync(join(restored, "photos", photoId))))).toEqual(jpeg("FRONT-PLAINTEXT"));

    // Only its owner can read what is unpacked, and nothing secret is in the clear.
    expect(statSync(restored).mode & 0o077).toBe(0);
    expect(statSync(join(restored, "tally.db")).mode & 0o077).toBe(0);
    expect(statSync(join(restored, "photos", photoId)).mode & 0o077).toBe(0);
    for (const secret of [TEST_KEY, Buffer.from(TEST_KEY, "base64"), NUMBER, "FRONT-PLAINTEXT"]) expect(result.stdout.includes(secret)).toBe(false);
    for (const secret of [TEST_KEY, NUMBER, PIN]) expect(result.stderr).not.toContain(secret);
    expect(readdirSync(temp)).toEqual([]);
  });

  test("backups and links made while spends arrive: no write fails, and no backup holds half a batch", async () => {
    const { ann, card } = await populated();
    getDb().query("UPDATE user SET is_admin = 1 WHERE id = ?").run(ann.id);
    let sent = 0;
    const send = async () => {
      const batch = Array.from({ length: 4 }, () => newEntry(card.id, { amountCents: 1, note: `batch ${sent}` }));
      expect((await post(ann.cookie, batch)).accepted).toHaveLength(4);
      sent++;
    };
    await send();
    let running = true;
    const commands = Promise.all([
      cli.run(["backup"], env()),
      cli.run(["backup"], env()),
      ...Array.from({ length: 6 }, () => cli.run(["device-link"], env({ TALLY_PUBLIC_URL: "https://tally.example.com" }))),
    ]).finally(() => {
      running = false;
    });
    while (running) {
      await send();
      await new Promise((done) => setImmediate(done));
    }
    const results = await commands;
    expect(results.map((result) => result.code)).toEqual(results.map(() => 0));
    expect(sent).toBeGreaterThan(1);

    for (const { stdout } of results.slice(0, 2)) {
      const restored = unpack(stdout);
      const copy = new Database(join(restored, "tally.db"), { readonly: true });
      const batches = copy.query<{ n: number }, []>("SELECT count(*) AS n FROM entry WHERE note LIKE 'batch%' GROUP BY note").all();
      copy.close();
      expect(batches.length).toBeGreaterThan(0);
      expect(batches.every(({ n }) => n === 4)).toBe(true);
      rmSync(join(scratch, "restored"), { recursive: true });
    }
  });

  test("a photo replaced while it runs: the photos it keeps are the ones its database names", async () => {
    const { ann, card } = await populated();
    const oldBack = await upload(ann.cookie, card.id, "back", "OLD-BACK");
    const staging = join(scratch, "staging");
    mkdirSync(staging);

    const [front, back] = [crypto.randomUUID(), crypto.randomUUID()];
    const bytes = await encryptBytes(jpeg("NEW"));
    // stageBackup has copied the database by the time it returns its promise.
    // Both photos are replaced before it can take their files, in the order an upload does it.
    const staged = stageBackup(getDb(), join(data.dir, "photos"), staging);
    for (const [side, id] of [
      ["front", front],
      ["back", back],
    ] as const) {
      writeFileSync(join(data.dir, "photos", id), bytes);
      rmSync(join(data.dir, "photos", photoRepo.replace({ id, cardId: card.id, side, contentType: "image/jpeg" })!));
    }
    expect(await staged).toMatchObject({ photos: 2, missingPhotos: 0 });

    const kept = readdirSync(join(staging, "data", "photos")).sort();
    expect(kept).toEqual([front, back].sort());
    expect(kept).not.toContain(oldBack);
    const copy = new Database(join(staging, "data", "tally.db"), { readonly: true });
    expect(
      copy
        .query<{ id: string }, []>("SELECT id FROM card_photo ORDER BY id")
        .all()
        .map((p) => p.id)
    ).toEqual(kept);
    copy.close();
  });

  test("a photo whose file is gone is reported, and the rest is still backed up", async () => {
    const { ann, card, photoId } = await populated();
    const back = await upload(ann.cookie, card.id, "back", "BACK");
    rmSync(join(data.dir, "photos", photoId));
    const result = await cli.run(["backup"], env());
    expect(result.code).toBe(1);
    expect(result.stderr).toContain("1 photo is missing");
    expect(readdirSync(join(unpack(result.stdout), "photos"))).toEqual([back]);
  });

  test("a deleted card's data is kept, not counted as a card, and restorable from the backup", async () => {
    const { ann, card, photoId } = await populated();
    await asUser(ann.cookie)(deleteCard, { id: card.id });
    const result = await cli.run(["backup"], env());
    expect(result.stderr).toContain("0 cards, 1 photo");
    const restored = unpack(result.stdout);
    expect(readdirSync(join(restored, "photos"))).toEqual([photoId]);

    // Tally, started on what was unpacked.
    closeDb();
    process.env.DATA_DIR = restored;
    await asUser(ann.cookie)(restoreCard, { id: card.id });
    const snapshot = await asUser(ann.cookie)(getSnapshot);
    expect(snapshot.cards).toMatchObject([{ id: card.id, number: NUMBER, hasPin: true, photos: [{ id: photoId }] }]);
    expect(snapshot.entries).toHaveLength(3);
    expect((await handlePhotoGet(photoRequest(ann.cookie, photoId), photoId)).status).toBe(200);
    closeDb();
    process.env.DATA_DIR = data.dir;
  });

  test("with the wrong key it writes nothing, and says how much it couldn't open", async () => {
    await populated();
    const result = await cli.run(["backup"], env({ TALLY_SECRET_KEY: OTHER_KEY }));
    expect(result.code).toBe(1);
    expect(result.stdout.length).toBe(0);
    expect(result.stderr).toContain("1 card number, 1 PIN, 1 photo");
    for (const secret of [OTHER_KEY, TEST_KEY, NUMBER, PIN]) expect(result.stderr).not.toContain(secret);
    expect(readdirSync(temp)).toEqual([]);
  });

  test("with no key, or a malformed one, it writes nothing and never echoes it", async () => {
    await populated();
    for (const key of ["", "not-a-key"]) {
      const result = await cli.run(["backup"], env({ TALLY_SECRET_KEY: key }));
      expect(result.code).toBe(1);
      expect(result.stdout.length).toBe(0);
      expect(result.stderr).toContain("TALLY_SECRET_KEY");
      expect(result.stderr).not.toContain("not-a-key");
    }
  });

  test("with no database it says so and makes no files", async () => {
    const empty = join(scratch, "empty");
    const result = await cli.run(["backup"], env({ DATA_DIR: empty }));
    expect(result).toMatchObject({ code: 1 });
    expect(result.stderr).toContain("There is no Tally database");
    expect(existsSync(empty)).toBe(false);
  });

  test("refuses a database another version of Tally has changed", async () => {
    await populated();
    getDb().exec("INSERT INTO migration (id, name) VALUES (999, 'from_the_future')");
    const result = await cli.run(["backup"], env());
    expect(result.code).toBe(1);
    expect(result.stdout.length).toBe(0);
    expect(result.stderr).toContain("different version of Tally");
  });

  test("an archive cut short is a failure, and the temporary copy still goes", async () => {
    const { ann, card } = await populated();
    // Bigger than a pipe holds, so the reader leaving is noticed.
    await upload(ann.cookie, card.id, "back", "x".repeat(2_000_000));
    const run = spawnSync("bash", ["-c", `"$0" --no-env-file "$1" backup | head -c 10 > /dev/null; exit "\${PIPESTATUS[0]}"`, process.execPath, cli.file], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, ...env() },
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("Don't keep the file");
    expect(run.stderr).not.toContain("Backed up");
    expect(readdirSync(temp)).toEqual([]);
  });

  test("refuses to write to a terminal", async () => {
    await populated();
    let shown = "";
    const child = Bun.spawn([process.execPath, "--no-env-file", cli.file, "backup"], {
      env: { PATH: process.env.PATH, ...env() },
      terminal: {
        data: (_terminal, bytes) => {
          shown += Buffer.from(bytes).toString();
        },
      },
    });
    expect(await child.exited).toBe(1);
    await expect.poll(() => shown).toContain("-T");
    expect(shown).not.toContain("tally.db");
  });
});

describe("what a backup leaves for the admin to see (getLastBackup)", () => {
  const MARK = "last-backup.json";
  const markIn = (dir: string) => join(dir, MARK);
  const leftovers = () => readdirSync(data.dir).filter((name) => name.includes("last-backup") && name !== MARK);
  /** The last backup, as an admin asks the server. */
  const asked = async () => asUser((await person("Admin", { isAdmin: true })).cookie)(getLastBackup);

  test("a finished backup is recorded with the time it finished, and isn't in its own archive", async () => {
    await populated();
    expect(await asked()).toBeNull();
    const before = Date.now();
    const result = await cli.run(["backup"], env());
    expect(result.code).toBe(0);
    const last = await asked();
    expect(last).toEqual({ finishedAt: expect.any(String), missingPhotos: 0 });
    expect(Date.parse(last!.finishedAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(last!.finishedAt)).toBeLessThanOrEqual(Date.now());
    expect(statSync(markIn(data.dir)).mode & 0o077).toBe(0);
    expect(leftovers()).toEqual([]);

    // A second one doesn't carry the first one's record either, so a restored copy says none is recorded.
    const again = await cli.run(["backup"], env());
    const restored = unpack(again.stdout);
    expect(readdirSync(restored).sort()).toEqual(["photos", "tally.db"]);
    closeDb();
    process.env.DATA_DIR = restored;
    expect(await asked()).toBeNull();
    closeDb();
    process.env.DATA_DIR = data.dir;
  });

  test("a backup with a photo missing is recorded, and says how many were", async () => {
    const { photoId } = await populated();
    rmSync(join(data.dir, "photos", photoId));
    expect((await cli.run(["backup"], env())).code).toBe(1);
    expect(await asked()).toMatchObject({ missingPhotos: 1 });
  });

  test("a backup that fails or is cut short leaves the last record as it was", async () => {
    const { ann, card } = await populated();
    await upload(ann.cookie, card.id, "back", "x".repeat(2_000_000));
    const cutShort = () =>
      spawnSync("bash", ["-c", `"$0" --no-env-file "$1" backup | head -c 10 > /dev/null; exit "\${PIPESTATUS[0]}"`, process.execPath, cli.file], {
        env: { PATH: process.env.PATH, ...env() },
      }).status;
    expect(cutShort()).toBe(1);
    expect((await cli.run(["backup"], env({ TALLY_SECRET_KEY: OTHER_KEY }))).code).toBe(1);
    expect(existsSync(markIn(data.dir))).toBe(false);

    expect((await cli.run(["backup"], env())).code).toBe(0);
    const good = readFileSync(markIn(data.dir), "utf8");
    expect(cutShort()).toBe(1);
    expect((await cli.run(["backup"], env({ TALLY_SECRET_KEY: OTHER_KEY }))).code).toBe(1);
    expect(readFileSync(markIn(data.dir), "utf8")).toBe(good);
    expect(leftovers()).toEqual([]);
  });

  test("a backup stopped while the archive is being written isn't recorded", async () => {
    const { ann, card } = await populated();
    await upload(ann.cookie, card.id, "back", "x".repeat(2_000_000));
    const child = Bun.spawn([process.execPath, "--no-env-file", cli.file, "backup"], {
      env: { PATH: process.env.PATH, ...env() },
      stdout: "pipe",
      stderr: "ignore",
    });
    // The pipe fills, and nobody reads on: the archive has started and can't finish.
    const reader = child.stdout.getReader();
    await reader.read();
    child.kill("SIGTERM");
    expect(await child.exited).toBe(1);
    await reader.cancel();
    expect(existsSync(markIn(data.dir))).toBe(false);
    expect(readdirSync(temp)).toEqual([]);
  });

  test("when it can't be recorded the backup is still good, and says Settings won't show it", async () => {
    await populated();
    // Nothing can be renamed over a folder, whoever runs it.
    mkdirSync(markIn(data.dir));
    const result = await cli.run(["backup"], env());
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("Backed up 1 card, 1 photo.");
    expect(result.stderr).toContain("The backup is good, but Tally couldn't record it, so Settings won't show it.");
    expect(readdirSync(unpack(result.stdout)).sort()).toEqual(["photos", "tally.db"]);
    expect(leftovers()).toEqual([]);
  });
});
