import { type ToastHandle, type ToastOptions, toast } from "@sixthshift/design-system/overlay";
import { formatCents, formatDelta } from "../../lib/money";
import { EntryToastView } from "./EntryToastView";

/** How long Undo stays on offer after a save (spec §3.3 step 5). */
export const UNDO_WINDOW_MS = 8000;

/** Under the toast's title when the phone couldn't store the entry. */
const UNSAVED_WARNING = "Not saved on this device yet. Keep Tally open until it sends.";

export type EntryToastOptions = {
  /** Whether the entry is stored on this phone. False adds a warning. */
  saved: boolean;
  /** The change the entry made: negative for a spend, positive for a top up. */
  deltaCents: number;
  /** The card's balance after the entry. */
  balanceCents: number;
  currency?: string;
  /** Called from the toast's Undo button. The caller logs the void. */
  onUndo: () => void;
  /** Words in place of "−$12.40 · $37.60 left", for a balance check, whose change isn't the point. */
  title?: string;
  /** A line under the title, after any warning: what a balance check found. */
  detail?: string;
};

/** The toast's words: "−$12.40 · $37.60 left". */
export function entryToastTitle(deltaCents: number, balanceCents: number, currency = "AUD"): string {
  return `${formatDelta(deltaCents, currency)} · ${formatCents(balanceCents, currency)} left`;
}

// The one entry toast on screen. A newer one replaces it rather than stacking:
// three spends in a row would otherwise pile three bars over the page, and the
// oldest Undo would be one tap from undoing the wrong spend.
let shown: ToastHandle | undefined;

/** Open `options` as the entry toast, closing whichever entry toast was showing. */
function showOnly(options: ToastOptions): ToastHandle {
  shown?.close();
  const handle = toast(options);
  shown = handle;
  return handle;
}

/** "Myer deleted", with an Undo for as long as an entry's, in the same place, so there is only ever one Undo on screen. */
export function showUndoToast(title: string, onUndo: () => void): ToastHandle {
  const handle = showOnly({
    title,
    action: "Undo",
    onAction: () => {
      handle.close();
      onUndo();
    },
    duration: UNDO_WINDOW_MS,
    component: EntryToastView,
  });
  return handle;
}

/** A plain line in the entry toast's place, such as "Spend undone · $50.00 left" or "Myer restored". Replaces the toast before it. `saved` as in `EntryToastOptions`. */
export function showEntryNotice(title: string, saved: boolean): ToastHandle {
  return showOnly({ title, children: saved ? undefined : UNSAVED_WARNING, component: EntryToastView });
}

/**
 * The toast after a spend, top up or balance check is logged, with Undo for eight seconds.
 * Opens on the design system's app-wide stack, so an `OverlayProvider` must be
 * mounted for it to show. Undo closes the toast before calling back, so it
 * can't be pressed twice.
 */
export function showEntryToast({ saved, deltaCents, balanceCents, currency = "AUD", onUndo, title, detail }: EntryToastOptions): ToastHandle {
  const handle = showOnly({
    title: title ?? entryToastTitle(deltaCents, balanceCents, currency),
    children: saved ? detail : detail === undefined ? UNSAVED_WARNING : `${UNSAVED_WARNING} ${detail}`,
    action: "Undo",
    onAction: () => {
      handle.close();
      onUndo();
    },
    duration: UNDO_WINDOW_MS,
    component: EntryToastView,
  });
  return handle;
}
