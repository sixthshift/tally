import { cn } from "@sixthshift/design-system/utils";
import type { CardStatus } from "../../domain/ledger";
import { AppLink } from "../ui/AppLink";
import { BalanceText } from "./BalanceText";
import { StatusBadge } from "./StatusBadge";
import { cardTone } from "./tone";

export type CardFrontProps = {
  merchant: string;
  label?: string;
  balanceCents: number;
  currency?: string;
  /** The wallet's name. Pass it only when the person is in more than one wallet (spec §3.5). */
  walletName?: string;
  status: CardStatus;
  daysToExpiry?: number | null;
};

const WRAP_TEXT = "@max-narrow:whitespace-normal @max-narrow:break-words";

const FRONT = "flex min-h-19 w-full gap-3 px-5 pt-3.5 pb-3 text-left @max-narrow:flex-col @max-narrow:items-stretch @max-narrow:gap-1.5";
/** The whole face of the card, where there is room for it: the shop at the top, the balance at the foot. */
const WHOLE = "md:min-h-44 md:flex-col md:justify-between md:[--amount-size:1.75rem]";

/**
 * What shows of a card in a wallet: the shop and its label, the balance, and
 * the card's status beneath it.
 *
 * Where the page is too narrow for both, which on a phone means enlarged text,
 * the balance goes under the name, and names and labels wrap rather than lose
 * their ends. The balance itself never wraps: past the width, it shrinks.
 */
function Front({ merchant, label, balanceCents, currency, walletName, status, daysToExpiry }: CardFrontProps) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col @max-narrow:flex-none">
        <span className={cn("truncate font-semibold text-lg leading-snug", WRAP_TEXT)}>{merchant}</span>
        {(label !== undefined || walletName !== undefined) && (
          <span className="flex min-w-0 items-center gap-1.5 text-(--tone-fg-quiet) text-sm @max-narrow:flex-wrap">
            {/* The label gives way first, down to a few letters, then the wallet's name, which never runs on under the balance. */}
            {label !== undefined && <span className={cn("min-w-8 truncate", WRAP_TEXT)}>{label}</span>}
            {label !== undefined && walletName !== undefined && <span aria-hidden="true">·</span>}
            {walletName !== undefined && (
              <span className={cn("shrink-0 truncate @max-narrow:max-w-full", WRAP_TEXT, label === undefined ? "max-w-full" : "max-w-[calc(100%-3.5rem)]")}>
                {walletName}
              </span>
            )}
          </span>
        )}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 md:flex-row md:items-center md:justify-between @max-narrow:@container @max-narrow:flex-row @max-narrow:flex-wrap @max-narrow:items-center @max-narrow:gap-x-2">
        <BalanceText size="small" fit cents={balanceCents} currency={currency} />
        {/* Below zero (two phones spent offline, spec §5): said in words, not by a colour alone. */}
        {balanceCents < 0 && (
          <span data-intent="danger" className="card-pill whitespace-nowrap rounded-full px-2 py-0.5 font-semibold text-xs">
            Check balance
          </span>
        )}
        <StatusBadge status={status} daysToExpiry={daysToExpiry} />
      </span>
    </>
  );
}

/**
 * One card in the wallet. The whole of it is a link to its page. In a stack
 * (`CardList`) the next card covers its last few pixels, so it has some to spare.
 */
export function CardRow({ href, className, ...front }: CardFrontProps & { href: string; className?: string }) {
  return (
    <AppLink
      href={href}
      {...cardTone(
        front.merchant,
        front.status,
        cn(
          FRONT,
          WHOLE,
          "card-ribbon cursor-pointer rounded-xl transition-[filter] hover:brightness-110 active:brightness-95 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2",
          className
        )
      )}
    >
      <Front {...front} />
    </AppLink>
  );
}

/** The same card, to look at: how Add card shows it taking shape. */
export function CardPreview(front: CardFrontProps) {
  return (
    <div {...cardTone(front.merchant, front.status, cn(FRONT, WHOLE, "card-ribbon min-h-28 rounded-xl shadow-md"))}>
      <Front {...front} />
    </div>
  );
}
