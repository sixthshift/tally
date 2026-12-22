import { cn } from "@sixthshift/design-system/utils";
import { useEffect, useState } from "react";
import type { SyncState } from "../../client/data";
import { formatRelative } from "../../lib/dates";

export type { SyncState };

export type SyncLineProps = SyncState & {
  /** The moment "2 h ago" is measured from. Omitted, the line keeps its own clock and refreshes each minute. */
  now?: Date;
};

export type SyncLineCopy = { text: string; tone: "quiet" | "danger" };

function waiting(pending: number): string {
  return `${pending} waiting to send`;
}

/**
 * The words for each sync state (spec §3.5, §6):
 *
 *   signed out        "Sign in to sync"
 *   offline           "Offline · last synced 2 h ago"
 *   server unreachable "Can't reach Tally"
 *   sending           "Sending 2 changes…"
 *   synced            "Synced just now"
 *
 * Each of the first three adds "· 2 waiting to send" when the outbox isn't empty,
 * and only then turns to the danger tone: something the person logged hasn't
 * reached anyone else yet. Everything else stays quiet, except that whenever
 * something waiting couldn't be stored on this phone, the line adds "· keep
 * Tally open" in the danger tone, sending or not.
 */
export function syncLineCopy({ unsaved, ...state }: SyncState, now: Date): SyncLineCopy {
  const copy = stateCopy(state, now);
  return unsaved ? { text: `${copy.text} · keep Tally open`, tone: "danger" } : copy;
}

function stateCopy({ online, pending, lastSyncedAt, error }: SyncState, now: Date): SyncLineCopy {
  const stuck = (text: string): SyncLineCopy => (pending > 0 ? { text: `${text} · ${waiting(pending)}`, tone: "danger" } : { text, tone: "quiet" });

  if (error === "signed-out") return stuck("Sign in to sync");
  if (!online || error === "offline") {
    return stuck(lastSyncedAt === undefined ? "Offline" : `Offline · last synced ${formatRelative(lastSyncedAt, now)}`);
  }
  if (error === "unreachable") return stuck("Can't reach Tally");
  if (pending > 0) return { text: `Sending ${pending} ${pending === 1 ? "change" : "changes"}…`, tone: "quiet" };
  if (lastSyncedAt === undefined) return { text: "Not synced yet", tone: "quiet" };
  return { text: `Synced ${formatRelative(lastSyncedAt, now)}`, tone: "quiet" };
}

/** The current time, refreshed every minute, so "2 h ago" doesn't go stale while the phone is offline. */
function useMinuteClock(enabled: boolean): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

/** The small line at the top of Home that says whether this phone's copy is current. */
export function SyncLine({ now, className, ...state }: SyncLineProps & { className?: string }) {
  const clock = useMinuteClock(now === undefined);
  const copy = syncLineCopy(state, now ?? clock);
  return (
    <p role="status" className={cn("text-xs", copy.tone === "danger" ? "font-medium text-fg-danger" : "text-fg-subtle", className)}>
      {copy.text}
    </p>
  );
}
