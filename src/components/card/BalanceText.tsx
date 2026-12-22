import { cn } from "@sixthshift/design-system/utils";
import { formatCents } from "../../lib/money";

export type BalanceTextProps = {
  cents: number;
  currency?: string;
  /** `large` leads a card's page; `small` sits at the right of a list row. Default `large`. */
  size?: "large" | "small";
  /** For `small`: shrinks rather than overflow the nearest `@container`. */
  fit?: boolean;
  className?: string;
  "data-testid"?: string;
};

/**
 * The size for an amount: `text-5xl` (or `base`, in a list), or as much of it as fits the
 * nearest `@container` on one line. Enlarged text and long amounts would run
 * off the screen, and "$1,234.50" cut or split across lines reads as another
 * amount. JetBrains Mono's characters are all 0.6em wide.
 */
export function amountFontSize(amount: string, size: "5xl" | "base" = "5xl"): string {
  return `min(var(--text-${size}), calc(100cqi / ${(amount.length * 0.6).toFixed(1)}))`;
}

/**
 * A card's balance, monospaced with tabular figures so amounts line up.
 *
 * A negative balance (two phones spent offline, spec §5) is never clamped. It
 * shows in danger colour, and the large size adds the hint that fixes it.
 * A balance of zero is quiet: the card is used up, and the status badge says so.
 */
export function BalanceText({ cents, currency = "AUD", size = "large", fit = false, className, "data-testid": testId }: BalanceTextProps) {
  const negative = cents < 0;
  const tone = negative ? "text-fg-danger" : cents === 0 ? "text-fg-subtle" : "text-fg-normal";

  const amount = formatCents(cents, currency);
  if (size === "small") {
    return (
      <span
        className={cn("whitespace-nowrap font-mono font-medium text-base tabular-nums", tone, className)}
        style={fit ? { fontSize: amountFontSize(amount, "base") } : undefined}
      >
        {amount}
      </span>
    );
  }
  return (
    <div className={cn("@container flex flex-col gap-1", className)}>
      <p
        data-testid={testId}
        className={cn("whitespace-nowrap font-mono font-semibold text-5xl tabular-nums tracking-tight", tone)}
        style={{ fontSize: amountFontSize(amount) }}
      >
        {amount}
      </p>
      {negative && <p className="text-fg-danger text-sm">Check the balance</p>}
    </div>
  );
}
