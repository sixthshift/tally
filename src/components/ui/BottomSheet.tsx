import { cn } from "@sixthshift/design-system/utils";
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useModalLayer } from "./useModalLayer";

export type BottomSheetProps = {
  open: boolean;
  /** Called on Escape, the phone's Back button, the Close button and a tap on the dimmed page behind. */
  onClose: () => void;
  /** The sheet's heading: names the dialog. */
  title: string;
  /** A line under the title. */
  description?: ReactNode;
  /** What takes focus when the sheet opens. Omitted, the sheet itself does. Never the Close button: Enter there would throw the sheet away. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
  /** Pinned under the content, in the thumb's reach: the sheet's buttons. */
  footer?: ReactNode;
};

/**
 * How long the sheet takes to leave. Its layer stays over the page that long,
 * catching taps: the sheet's Save sits where the bottom bar's Settings tab is,
 * and without this the second tap of a double tap on Save lands there and
 * leaves the card mid-purchase.
 */
export const EXIT_MS = 250;

function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

/**
 * A modal sheet anchored to the bottom of the screen, where the thumb is: the
 * spend, top-up and check sheets (spec §3.3 step 4). The design system's
 * Sheet slides in from the side and leaves the page behind it live, so this
 * one is Tally's own.
 *
 * Modal while open (./useModalLayer.ts). On close the sheet slides away over
 * `EXIT_MS`, still catching taps but hidden from assistive tech, and nothing in
 * it can be pressed or focused.
 */
export function BottomSheet({ open, onClose, title, description, initialFocus, children, footer }: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Leaving: set as `open` turns false, cleared once the exit has played.
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setClosing(!open);
  }
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => setClosing(false), EXIT_MS);
    return () => clearTimeout(timer);
  }, [closing]);

  useModalLayer({ open, onClose, panelRef: sheetRef, initialFocus });

  if ((!open && !closing) || typeof document === "undefined") return null;
  return createPortal(
    <div data-bottom-sheet-layer="" aria-hidden={closing || undefined} className="fixed inset-0 z-sheet flex flex-col justify-end lg:justify-center">
      {/* The dimmed page: a tap here closes, like Cancel. Not focusable; Escape and Close do the same for keyboards. */}
      <div
        aria-hidden="true"
        className={cn("absolute inset-0 bg-black/40", closing ? "animate-fade-out" : "animate-fade-in")}
        onClick={() => !closing && onCloseRef.current()}
      />
      <div
        ref={sheetRef}
        // Still a dialog while leaving, but the layer is aria-hidden then, so it's gone from the accessibility tree.
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description === undefined ? undefined : descriptionId}
        tabIndex={-1}
        inert={closing || undefined}
        className={cn(
          "@container relative mx-auto flex max-h-[min(100dvh-1.5rem,52rem)] w-full max-w-xl flex-col rounded-t-xl lg:max-w-md lg:rounded-xl bg-bg-normal text-fg-normal shadow-lg outline-hidden",
          closing ? "animate-slide-up-out" : "animate-slide-up-in",
          "pb-[env(safe-area-inset-bottom)]"
        )}
      >
        <div className="flex items-start gap-2 pt-3 pr-3 pb-1 pl-5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-2">
            <h2 id={titleId} className="font-bold text-xl tracking-tight">
              {title}
            </h2>
            {description !== undefined && (
              <p id={descriptionId} className="text-fg-subtle text-sm">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={() => onCloseRef.current()}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-bg-subtle-hovered text-fg-subtle transition-colors hover:bg-bg-subtle-pressed hover:text-fg-normal focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <CloseIcon />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">{children}</div>
        {footer !== undefined && <div className="flex flex-wrap gap-2 px-5 pt-1 pb-4">{footer}</div>}
      </div>
      {/* While leaving: a clear shield over everything, so a late tap lands on nothing. */}
      {closing && <div data-bottom-sheet-shield="" aria-hidden="true" className="absolute inset-0" />}
    </div>,
    document.body
  );
}
