import { type ToastStore, toastStore } from "@sixthshift/design-system/overlay";
import { useSyncExternalStore } from "react";
import { subscribeLayers, toastsHeld } from "./layers";

const NONE = toastStore.snapshot().slice(0, 0);
/** The app's stack, still taking new toasts but showing none. */
const waiting: ToastStore = { ...toastStore, snapshot: () => NONE };

/**
 * The toast stack for the root's `OverlayProvider`. Toasts wait while a panel is
 * open over the page: they would cover a barcode being scanned, and everything
 * outside the panel is inert, so their buttons would do nothing. They wait for
 * a confirmation too, whose words they would cover. Each one's
 * time starts again when it is back on screen, so an Undo is never lost.
 */
export function useWaitingToasts(): ToastStore {
  const held = useSyncExternalStore(subscribeLayers, toastsHeld, () => false);
  return held ? waiting : toastStore;
}
