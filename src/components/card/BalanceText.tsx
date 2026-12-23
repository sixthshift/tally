import { cn } from "@sixthshift/design-system/utils";
import { formatCents } from "../../lib/money";

export type BalanceTextProps = {
  cents: number;
  currency?: string;
  /** `large` leads a card's page; `small` sits at the right of a card in the wallet. Default `large`. */
  size?: "large" | "small";
  /** For `small`: shrinks rather than overflow the nearest `@container`. */
  fit?: boolean;
  className?: string;
  "data-testid"?: string;
};

/**
 * The size for an amount: `text-6xl` (or `lg`, in a list), or as much of it as fits the
 * nearest `@container` on one line. Enlarged text and long amounts would run
 * off the screen, and "$1,234.50" cut or split across lines reads as another
 * amount. Inter's tabular figures are 0.65em wide, and nothing else in an
 * amount is wider. A list may ask for a larger one with `--amount-size`.
 */
export function amountFontSize(amount: string, size: "6xl" | "5xl" | "lg" = "6xl"): string {
  return `min(${size === "lg" ? "var(--amount-size, var(--text-lg))" : `var(--text-${size})`}, calc(100cqi / ${(amount.length * 0.65).toFixed(1)}))`;
}

/**
 * A card's balance, in tabular figures so amounts line up. It takes the
 * colour of the card it is on, so a negative balance (two phones spent offline,
 * spec §5), which is never clamped, is said in words beside it.
 */
export function BalanceText({ cents, currency = "AUD", size = "large", fit = false, className, "data-testid": testId }: BalanceTextProps) {
  const amount = formatCents(cents, currency);
  if (size === "small") {
    return (
      <span
        className={cn("whitespace-nowrap font-semibold text-lg tabular-nums leading-snug", className)}
        style={fit ? { fontSize: amountFontSize(amount, "lg") } : undefined}
      >
        {amount}
      </span>
    );
  }
  return (
    <p
      data-testid={testId}
      className={cn("whitespace-nowrap font-bold text-6xl tabular-nums leading-none tracking-tight", className)}
      style={{ fontSize: amountFontSize(amount) }}
    >
      {amount}
    </p>
  );
}
