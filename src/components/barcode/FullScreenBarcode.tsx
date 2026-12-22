import { cn } from "@sixthshift/design-system/utils";
import { type ReactNode, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { groupNumber } from "../../domain/card";
import { BalanceText } from "../card/BalanceText";
import { useModalLayer } from "../ui/useModalLayer";
import { BarcodeGraphic, barcodeLabel } from "./Barcode";
import { type BarcodeFormat, encodeBarcode } from "./encode";

export type FullScreenBarcodeProps = {
  open: boolean;
  /** Called on Escape, from the Close button, and on the phone's Back button. Nothing else closes it: a tap that just misses a button mustn't, mid-payment. */
  onClose: () => void;
  format: BarcodeFormat;
  /** The card number. Spaces are ignored. */
  value: string;
  /** Shown above the barcode, so the person can see they opened the right card. */
  merchant?: string;
  balanceCents: number;
  currency?: string;
  /** What else paying needs, under the number: the card page's PIN row and primary button. */
  children?: ReactNode;
};

const subscribeNothing = () => () => {};

/**
 * The barcode at the register (spec §3.3 step 3): white in both themes, as large
 * as the screen allows, with the balance above it, and beneath it the number, a
 * reminder about brightness, and `children`.
 *
 * `data-theme="light"` gives everything on it the light theme's colours
 * (src/styles/theme.css), since dark mode's are pale on white.
 *
 * Built here rather than on the design system's Modal, which always draws its
 * own bordered, themed panel and has no full-bleed size. It shares BottomSheet's
 * layer, so the spend sheet, opened later, rises over it.
 */
export function FullScreenBarcode({ open, onClose, format, value, merchant, balanceCents, currency, children }: FullScreenBarcodeProps) {
  // A portal needs `document`; on the server (and in renderToString) there is none.
  const isClient = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false
  );
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const encoded = useMemo(() => encodeBarcode(format, value), [format, value]);
  useModalLayer({ open, onClose, panelRef, initialFocus: closeRef });

  useEffect(() => {
    if (!open) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [open]);

  if (!open || !isClient) return null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={merchant === undefined ? "Barcode" : `${merchant} barcode`}
      data-theme="light"
      className="fixed inset-0 z-sheet flex animate-fade-in flex-col overflow-y-auto bg-white pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] text-black landscape:gap-4"
    >
      {/* Close drops to its own line only when enlarged text leaves the balance no room beside it. The merchant wraps in the balance's column, and never widens it. */}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-min flex-1 flex-col landscape:min-w-0 landscape:flex-row landscape:items-baseline landscape:gap-4">
          {merchant !== undefined && (
            <p className="line-clamp-2 w-0 min-w-full break-words font-semibold text-lg leading-snug landscape:line-clamp-1 landscape:w-auto landscape:min-w-0">
              {merchant}
            </p>
          )}
          <p className="shrink-0">
            <span className="sr-only">Balance </span>
            <BalanceText cents={balanceCents} currency={currency} size="small" className="font-semibold text-2xl" />
          </p>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="ml-auto h-11 min-w-[min(6rem,30vw)] shrink-0 cursor-pointer rounded-full border border-black/20 px-[min(1.25rem,5vw)] font-medium text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2"
        >
          Close
        </button>
      </div>
      {/* Takes all the height left over. On a screen too short for everything it keeps enough to scan, and the screen scrolls. */}
      <div className={cn("relative flex w-full flex-1 shrink-0 items-center justify-center", format === "qr" ? "min-h-48" : "min-h-24", "landscape:min-h-20")}>
        {encoded.ok ? (
          <BarcodeGraphic encoded={encoded} label={barcodeLabel(format, value)} className="absolute inset-0 size-full" />
        ) : (
          <p className="max-w-sm text-center text-base">{encoded.message}</p>
        )}
      </div>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col items-center gap-1 landscape:flex-row landscape:justify-center landscape:gap-4">
          <p className="min-w-0 max-w-full break-words text-center font-mono text-xl tabular-nums">{groupNumber(value)}</p>
          <p className="shrink-0 text-center text-black/60 text-sm">Turn your screen brightness up.</p>
        </div>
        {children !== undefined && (
          <div className="mx-auto flex w-full max-w-xl flex-col gap-3 landscape:max-w-none landscape:flex-row landscape:items-center landscape:*:flex-1">
            {children}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
