// `backup`: a tar of the database and the photos it names, on standard output,
// made while the server runs (docs/spec.md §7.6, docs/deploy.md).
//
// Everything is copied and checked in a private temporary folder first, so
// nothing is written out until it is known to be whole and readable. Messages
// go to standard error: standard output is the archive.
import { Database } from "bun:sqlite";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { chmod, copyFile, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isatty } from "node:tty";
import { DB_FILE } from "../db/connection/open";
import { assertKeyConfigured, DecryptError, decryptBytes, decryptString } from "../server/crypto";
import { recordBackup } from "../server/lastBackup";
import { type KnownMigration, openLiveDatabase } from "./database";
import { explain, Refusal } from "./refusal";

export type Staged = { cards: number; photos: number; missingPhotos: number };

const counted = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;

/** Copy a photo file. False when it isn't there. */
async function copyPhoto(from: string, to: string): Promise<boolean> {
  try {
    await copyFile(from, to);
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return false;
    throw error;
  }
  await chmod(to, 0o600);
  return true;
}

/**
 * Put `data/tally.db` and `data/photos/` in `staging`, agreeing with each
 * other, while the server goes on writing to `live`.
 *
 * The database is copied first, by SQLite, as it stood at one moment. A photo
 * file never changes, but replacing or deleting a photo removes its file, so
 * one the copy names may be gone by the time it is wanted. The database is
 * then copied again. A photo gone twice running, still named, is truly missing.
 */
export async function stageBackup(live: Database, photosDir: string, staging: string): Promise<Staged> {
  const dbCopy = join(staging, "data", DB_FILE);
  const photosCopy = join(staging, "data", "photos");
  mkdirSync(photosCopy, { recursive: true, mode: 0o700 });

  let missing = new Set<string>();
  for (;;) {
    rmSync(dbCopy, { force: true });
    live.query("VACUUM INTO ?").run(dbCopy);
    const copy = new Database(dbCopy, { readonly: true });
    const named = copy
      .query<{ id: string }, []>("SELECT id FROM card_photo")
      .all()
      .map((photo) => photo.id);
    const cards = copy
      .query<{ n: number }, []>(
        "SELECT count(*) AS n FROM card JOIN wallet ON wallet.id = wallet_id WHERE card.deleted_at IS NULL AND wallet.deleted_at IS NULL"
      )
      .get()!.n;
    copy.close();

    const gone = new Set<string>();
    for (const id of named) {
      if (existsSync(join(photosCopy, id))) continue;
      if (!(await copyPhoto(join(photosDir, id), join(photosCopy, id)))) gone.add(id);
    }
    if (gone.isSubsetOf(missing)) {
      const wanted = new Set(named);
      for (const id of await readdir(photosCopy)) if (!wanted.has(id)) rmSync(join(photosCopy, id));
      return { cards, photos: named.length - gone.size, missingPhotos: gone.size };
    }
    missing = gone;
  }
}

/** Refuse a damaged copy, and one this key can't open. What it decrypts is thrown away. */
async function checkStaged(staging: string): Promise<void> {
  const opens = async (attempt: Promise<unknown>): Promise<boolean> => {
    try {
      await attempt;
      return true;
    } catch (error) {
      if (error instanceof DecryptError) return false;
      throw error;
    }
  };
  let numbers = 0;
  let pins = 0;
  let photos = 0;
  const copy = new Database(join(staging, "data", DB_FILE), { readonly: true });
  try {
    const verdict = copy.query<{ integrity_check: string }, []>("PRAGMA integrity_check").all();
    if (verdict.length !== 1 || verdict[0]!.integrity_check !== "ok") throw new Refusal("The database is damaged: SQLite's integrity check failed.");
    for (const card of copy.query<{ number: string | null; pin: string | null }, []>("SELECT number_enc AS number, pin_enc AS pin FROM card").all()) {
      if (card.number !== null && !(await opens(decryptString(card.number)))) numbers++;
      if (card.pin !== null && !(await opens(decryptString(card.pin)))) pins++;
    }
  } finally {
    copy.close();
  }
  const photosDir = join(staging, "data", "photos");
  for (const id of await readdir(photosDir)) if (!(await opens(decryptBytes(await readFile(join(photosDir, id)))))) photos++;

  const failed = [numbers && counted(numbers, "card number"), pins && counted(pins, "PIN"), photos && counted(photos, "photo")].filter(Boolean);
  if (failed.length > 0) {
    throw new Refusal(`This TALLY_SECRET_KEY can't open ${failed.join(", ")}. If the key was changed, find the old one: nothing else can open them.`);
  }
}

/** Stream `staging`'s data folder to standard output, straight from the system's tar. */
function writeArchive(staging: string): Promise<void> {
  return new Promise((done, fail) => {
    // Its own small environment: the key has no business in another program's.
    const tar = spawn("tar", ["-cf", "-", "-C", staging, "data"], { stdio: ["ignore", "inherit", "inherit"], env: { PATH: process.env.PATH ?? "" } });
    tar.on("error", fail);
    tar.on("close", (code) => (code === 0 ? done() : fail(new Refusal("The archive was cut short."))));
  });
}

/** Write the backup to standard output, say on standard error what is in it, and record when it finished. True when nothing was missing. */
export async function backup(dataDir: string, known: readonly KnownMigration[]): Promise<boolean> {
  if (isatty(1))
    throw new Refusal("The backup is a file, not text for a terminal. Add -T after exec, and send it to a file with > (docs/deploy.md has the command).");

  let staging: string | undefined;
  const cleanUp = () => {
    if (staging) rmSync(staging, { recursive: true, force: true });
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => {
      cleanUp();
      process.exit(1);
    });
  }

  let staged: Staged;
  let finishedAt: string;
  try {
    assertKeyConfigured();
    const live = openLiveDatabase(dataDir, known);
    try {
      staging = mkdtempSync(join(tmpdir(), "tally-backup-"));
      staged = await stageBackup(live, join(dataDir, "photos"), staging);
    } finally {
      live.close();
    }
    await checkStaged(staging);
    await writeArchive(staging);
    finishedAt = new Date().toISOString();
  } catch (error) {
    throw new Refusal(`${explain(error)}\nThe backup failed. Don't keep the file.`);
  } finally {
    cleanUp();
  }

  console.error(`Backed up ${counted(staged.cards, "card")}, ${counted(staged.photos, "photo")}.`);
  if (staged.missingPhotos > 0) {
    const isAre = staged.missingPhotos === 1 ? "is" : "are";
    console.error(
      `${counted(staged.missingPhotos, "photo")} ${isAre} missing from the data folder, so not in the backup. Everything else is there: keep the file.`
    );
  }
  console.error("The key is not in it. Nobody can read the card numbers, PINs or photos without TALLY_SECRET_KEY, so keep the key too, somewhere else.");
  try {
    recordBackup(dataDir, { finishedAt, missingPhotos: staged.missingPhotos });
  } catch (error) {
    // The archive is whole whatever happens here, so this is no reason to fail.
    console.error(`${explain(error)}\nThe backup is good, but Tally couldn't record it, so Settings won't show it.`);
  }
  return staged.missingPhotos === 0;
}
