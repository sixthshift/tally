import { Badge } from "@sixthshift/design-system/badge";
import { cn } from "@sixthshift/design-system/utils";
import type { CardStatus } from "../../domain/ledger";
import { AppLink } from "../ui/AppLink";
import { BalanceText } from "./BalanceText";
import { SMALL_BADGE, StatusBadge } from "./StatusBadge";

type CardRowTarget = { href: string; onSelect?: never } | { onSelect: () => void; href?: never };

export type CardRowProps = CardRowTarget & {
  merchant: string;
  label?: string;
  balanceCents: number;
  currency?: string;
  /** The wallet's name. Pass it only when the person is in more than one wallet (spec §3.5). */
  walletName?: string;
  status: CardStatus;
  daysToExpiry?: number | null;
  /** More classes for the row, such as Home's clearance for the floating action. */
  className?: string;
};

const ROW =
  "flex min-h-16 w-full cursor-pointer items-center gap-3 py-3 pr-(--fab-clearance,1rem) pl-4 text-left @max-narrow:flex-col @max-narrow:items-stretch @max-narrow:gap-1.5 @max-narrow:pr-4 transition-colors hover:bg-bg-subtle-hovered active:bg-bg-subtle-pressed focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-inset";

const WRAP_TEXT = "@max-narrow:whitespace-normal @max-narrow:break-words";

/**
 * One card in a list: merchant and label on the left, the balance right-aligned
 * in mono with the card's status beneath it. The whole row is the tap target,
 * a link with `href` or a button with `onSelect`.
 *
 * Where the page is too narrow for both, which on a phone means enlarged text,
 * the balance goes under the name, and names and labels wrap rather than lose
 * their ends. The balance itself never wraps: past the width, it shrinks.
 *
 * It has no surface of its own. Put rows inside the page's one data container
 * (a design-system `Card` with `divide-y`), so the list lifts as a whole.
 * Everything inside is a `<span>`, which a `<button>` can legally hold.
 */
export function CardRow({ href, onSelect, merchant, label, balanceCents, currency, walletName, status, daysToExpiry, className }: CardRowProps) {
  const content = (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 @max-narrow:flex-none">
        <span className={cn("truncate font-medium text-base text-fg-normal", WRAP_TEXT)}>{merchant}</span>
        {(label !== undefined || walletName !== undefined) && (
          <span className="flex min-w-0 items-center gap-2 text-fg-subtle text-sm @max-narrow:flex-wrap @max-narrow:gap-y-1">
            {/* The label gives way first, down to a few letters, then the wallet's name, which never runs on under the balance. */}
            {label !== undefined && <span className={cn("min-w-8 truncate", WRAP_TEXT)}>{label}</span>}
            {walletName !== undefined && (
              <Badge
                variant="outline"
                intent="neutral"
                size="sm"
                className={cn(SMALL_BADGE, "shrink-0 font-medium @max-narrow:max-w-full", label === undefined ? "max-w-full" : "max-w-[calc(100%-2.5rem)]")}
              >
                <span className={cn("truncate", WRAP_TEXT)}>{walletName}</span>
              </Badge>
            )}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 @max-narrow:@container @max-narrow:flex-row @max-narrow:flex-wrap @max-narrow:items-center @max-narrow:gap-x-2 @max-narrow:pr-[calc(var(--fab-clearance,1rem)-1rem)]">
        <BalanceText size="small" fit cents={balanceCents} currency={currency} />
        {/* Below zero (two phones spent offline, spec §5): said in words, not by the red alone. */}
        {balanceCents < 0 && (
          <Badge variant="soft" intent="danger" size="sm" className={cn(SMALL_BADGE, "whitespace-nowrap")}>
            Check balance
          </Badge>
        )}
        <StatusBadge status={status} daysToExpiry={daysToExpiry} size="sm" />
      </span>
    </>
  );

  if (href !== undefined) {
    return (
      <AppLink href={href} className={cn(ROW, className)}>
        {content}
      </AppLink>
    );
  }
  return (
    <button type="button" onClick={onSelect} className={cn(ROW, "bg-transparent", className)}>
      {content}
    </button>
  );
}
