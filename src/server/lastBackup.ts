// When the backup command last finished, for the admin (docs/spec.md §7.6).
// A file beside the database, not a row in it: `backup` runs in a second
// process and changes nothing in the database. The archive holds only the
// database and photos, so restored data starts with no record.
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const LastBackup = z.object({
  /** When the whole archive had been written out. Nobody here knows whether it was kept. */
  finishedAt: z.iso.datetime(),
  /** Photos the database names whose files were gone, so weren't in it. */
  missingPhotos: z.int().nonnegative(),
});
export type LastBackup = z.infer<typeof LastBackup>;

const fileIn = (dataDir: string) => join(dataDir, "last-backup.json");

/** Replace the record, whole or not at all: the server may read it at any moment. */
export function recordBackup(dataDir: string, backup: LastBackup): void {
  const half = `${fileIn(dataDir)}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(half, JSON.stringify(backup), { mode: 0o600 });
    renameSync(half, fileIn(dataDir));
  } catch (error) {
    rmSync(half, { force: true });
    throw error;
  }
}

/** The record, or null when there is none. Throws for one it can't read: that isn't "none". */
export function readLastBackup(dataDir: string): LastBackup | null {
  let text: string;
  try {
    text = readFileSync(fileIn(dataDir), "utf8");
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return null;
    throw error;
  }
  return LastBackup.parse(JSON.parse(text));
}
