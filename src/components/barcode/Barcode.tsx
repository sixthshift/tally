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
export function BarcodeGraphic({
  encoded,
  label,
  stretch = false,
  className,
}: {
  encoded: Extract<EncodedBarcode, { ok: true }>;
  label: string;
  /** Fill the space both ways: only for bars, where taller is easier to scan. Never a QR code. */
  stretch?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${encoded.width} ${encoded.height}`}
      preserveAspectRatio={stretch ? "none" : undefined}
      role="img"
      aria-label={label}
      className={cn("block", className)}
    >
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
  className?: string;
};

/**
 * A card's barcode, drawn on the device from its number, on white. Used on the
 * card page (tap for full screen) and as the live preview while adding a card,
 * which is why a number that doesn't fit the format shows a plain reason inline
 * instead of failing: the person is still typing.
 */
export function Barcode({ format, value, onExpand, className }: BarcodeProps) {
  const encoded = useMemo(() => (format === "none" ? null : encodeBarcode(format, value)), [format, value]);
  if (format === "none" || encoded === null) return null;
  if (!encoded.ok) {
    return (
      <Message intent="warning" size="sm" className={cn("m-3", className)}>
        {encoded.message}
      </Message>
    );
  }

  const graphic = (
    <BarcodeGraphic
      encoded={encoded}
      label={barcodeLabel(format, value)}
      stretch={format !== "qr"}
      className={format === "qr" ? "mx-auto aspect-square w-full max-w-52" : "mx-auto h-28 w-full max-w-sm"}
    />
  );
  if (onExpand === undefined) return <div className={cn("bg-white p-5", className)}>{graphic}</div>;
  return (
    <button
      type="button"
      onClick={onExpand}
      aria-label="Show barcode full screen"
      className={cn(
        "relative block w-full cursor-pointer bg-white px-5 pt-6 pb-5 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset",
        className
      )}
    >
      {graphic}
    </button>
  );
}
