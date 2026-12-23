import { useSyncExternalStore } from "react";

/** Where a page has room for the sidebar and a second column: Tailwind's `lg`, which the classes for the same change use. */
const WIDE = "(min-width: 64rem)";

function subscribe(listener: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/**
 * Whether the window is wide, for what moves between layouts rather than
 * restyles. Drawing it in both places and hiding one would leave two of the
 * same button in the page. Everything else uses `lg:`.
 */
export function useWide(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE).matches,
    () => false
  );
}
