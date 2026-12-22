// The admin's view of backups (docs/spec.md §3.8, §8). Making one is a command
// on the server (src/cli/backup.ts), never something the app can do.
import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "../auth/session";
import { dataDir } from "../core/boot";
import { NotFoundError } from "../core/errors";
import { type LastBackup, readLastBackup } from "../lastBackup";

export type { LastBackup };

/** When the backup command last finished, or null when that isn't recorded. Anyone but the admin is refused as by `listPeople`. */
export const getLastBackup = createServerFn({ method: "GET" }).handler(async (): Promise<LastBackup | null> => {
  const me = await requireUser();
  if (!me.isAdmin) throw new NotFoundError();
  return readLastBackup(dataDir());
});
