import { Message } from "@sixthshift/design-system/message";
import { cn } from "@sixthshift/design-system/utils";
import { useMemo } from "react";
import { groupNumber } from "../../domain/card";
import { type BarcodeFormat, type EncodedBarcode, encodeBarcode, FORMAT_NAMES } from "./encode";

/**
 * The drawing itself. Always black on white, whatever the theme: a scanner reads
 * contrast, and a dark-mode barcode (light bars on dark) fails at most registers.
 * `black` and `white` are the design system's two fixed colours for exactly this.
 */
export function BarcodeGraphic({ encoded, label, className }: { encoded: Extract<EncodedBarcode, { ok: true }>; label: string; className?: string }) {
  return (
    <svg viewBox={`0 0 ${encoded.width} ${encoded.height}`} role="img" aria-label={label} className={cn("block", className)}>
      {/* Keyed by the path data: each drawing is fixed, and no two of its paths are the same. */}
      {encoded.paths.map((path) =>
        path.strokeWidth === undefined ? (
          <path key={path.d} d={path.d} fillRule={path.fillRule} className="fill-black" />
        ) : (
          <path key={path.d} d={path.d} strokeWidth={path.strokeWidth} fill="none" className="stroke-black" />
        )
      )}
    </svg>
  );
}

export function barcodeLabel(format: BarcodeFormat, value: string): string {
  return `${FORMAT_NAMES[format]} barcode for ${groupNumber(value)}`;
}

export type BarcodeProps = {
  /** The card's barcode type. `none` renders nothing. */
  format: BarcodeFormat | "none";
  /** The card number. Spaces are ignored. */
  value: string;
  /** Called when the barcode is tapped, to open full-screen mode. Omitted, the barcode isn't a button. */
  onExpand?: () => void;
  /** Show the grouped number beneath the bars. Default true. */
  showNumber?: boolean;
  className?: string;
};

/**
 * A card's barcode, drawn on the device from its number. Used on the card page
 * (tap for full screen) and as the live preview while adding a card, which is
 * why a number that doesn't fit the format shows a plain reason inline instead
 * of failing: the person is still typing.
 */
export function Barcode({ format, value, onExpand, showNumber = true, className }: BarcodeProps) {
  const encoded = useMemo(() => (format === "none" ? null : encodeBarcode(format, value)), [format, value]);
  if (format === "none" || encoded === null) return null;
  if (!encoded.ok) {
    return (
      <Message intent="warning" size="sm" className={className}>
        {encoded.message}
      </Message>
    );
  }

  const graphic = (
    <span className="flex w-full flex-col items-center gap-2 rounded-lg border border-border-subtle bg-white px-4 py-4 text-black">
      <BarcodeGraphic
        encoded={encoded}
        label={barcodeLabel(format, value)}
        className={format === "qr" ? "aspect-square w-full max-w-48" : "h-auto max-h-32 w-full max-w-sm"}
      />
      {showNumber && <span className="font-mono text-base tabular-nums tracking-wider">{groupNumber(value)}</span>}
    </span>
  );

  if (onExpand === undefined) return <div className={className}>{graphic}</div>;
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label="Show barcode full screen"
      className={cn(
        "block w-full cursor-pointer rounded-lg transition-opacity focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 active:opacity-80",
        className
      )}
    >
      {graphic}
    </button>
  );
}
