import { type RefObject, useEffect, useRef } from "react";
import { openLayer, settleLayers } from "./layers";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * What a panel portalled to the body needs to be modal: the spend sheet
 * (./BottomSheet.tsx) and the full-screen barcode (../barcode/FullScreenBarcode.tsx).
 *
 * While open: everything else on the page is `inert` (no taps, no focus, not
 * read out), Tab and Shift+Tab cycle inside the panel, Escape and the phone's
 * Back button (./layers.ts) call `onClose`, toasts wait (./useWaitingToasts.ts),
 * and focus starts on `initialFocus`, or the panel itself. On close, focus goes
 * back to whatever opened it.
 *
 * Panels stack: one opened over another makes it inert like the rest of the
 * page, and an inert panel leaves the keys to the one on top.
 */
export function useModalLayer({
  open,
  onClose,
  panelRef,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  panelRef: RefObject<HTMLElement | null>;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    // Closed on arrival: a reload while it was open left its history step behind.
    if (!open) return settleLayers();
    const panel = panelRef.current;
    if (!panel) return;
    const closed = openLayer(() => onCloseRef.current());
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // The page behind goes inert: every child of <body> but the one holding the panel.
    const madeInert: Element[] = [];
    for (const element of Array.from(document.body.children)) {
      if (element.contains(panel) || element.hasAttribute("inert")) continue;
      element.setAttribute("inert", "");
      madeInert.push(element);
    }
    (initialFocus?.current ?? panel).focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (panel.closest("[inert]") !== null) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0]!;
      const last = focusable.at(-1)!;
      const active = document.activeElement;
      const inside = active instanceof Node && panel.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      closed();
      document.removeEventListener("keydown", onKeyDown, true);
      for (const element of madeInert) element.removeAttribute("inert");
      opener?.focus({ preventScroll: true });
    };
  }, [open, panelRef, initialFocus]);
}
