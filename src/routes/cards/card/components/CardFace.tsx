import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { cn } from "@sixthshift/design-system/utils";
import type { ReactNode } from "react";
import { copyText, photoUrl } from "../../../../client/cards";
import { Barcode } from "../../../../components/barcode/Barcode";
import { BalanceText } from "../../../../components/card/BalanceText";
import { StatusBadge } from "../../../../components/card/StatusBadge";
import { AppLink } from "../../../../components/ui/AppLink";
import { CopyIcon } from "../../../../components/ui/icons";
import { type CardWithBalance, expiryOf, groupNumber } from "../../../../domain/card";
import { formatDate } from "../../../../lib/dates";

/**
 * The words for a card's expiry beside its balance (spec §3.4): "Expires
 * 12 Mar 2027"; on the day, "Expires today"; from the next day, "Expired
 * 23 Oct 2026". Without a date, "No expiry" only if a person said so, and
 * otherwise "Expiry not recorded". Colour is never the only signal: the words say it.
 */
export function expiryText(card: Pick<CardWithBalance, "expiresOn" | "noExpiry" | "daysToExpiry">): string {
  if (card.expiresOn === null || card.daysToExpiry === null) return expiryOf(card) === "none" ? "No expiry" : "Expiry not recorded";
  const date = formatDate(card.expiresOn);
  if (card.daysToExpiry < 0) return `Expired ${date}`;
  if (card.daysToExpiry === 0) return "Expires today";
  return `Expires ${date}`;
}

/** The most letters of a name sure to fit the top bar's two lines with large text. */
const NARROW_BAR = 16;

/** The top of a card's page, drawn as the card itself: the balance, what the card is, and when it runs out. */
export function CardHero({
  card,
  walletName,
  canChange,
}: {
  card: CardWithBalance;
  walletName?: string;
  /** Editing works now, so a missing expiry links to it. */
  canChange: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      {/* The top bar keeps two lines of a name; a longer one is given whole here. */}
      {card.merchant.length > NARROW_BAR && (
        <p className={cn("break-words font-medium", card.merchant.length <= 40 && "hidden @max-narrow:block")}>{card.merchant}</p>
      )}
      <BalanceText cents={card.balanceCents} currency={card.currency} data-testid="balance" />
      {card.balanceCents < 0 && <p className="font-medium">Check the balance</p>}
      {(card.label !== null || walletName !== undefined) && (
        <p className="flex flex-wrap gap-x-1.5 text-(--tone-fg-quiet)">
          {card.label !== null && <span className="min-w-0 break-words">{card.label}</span>}
          {card.label !== null && walletName !== undefined && <span aria-hidden="true">·</span>}
          {walletName !== undefined && <span className="min-w-0 break-words">{walletName}</span>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-(--tone-fg-quiet)">
        <StatusBadge status={card.status} daysToExpiry={card.daysToExpiry} />
        <p>{expiryText(card)}</p>
        {expiryOf(card) === "unknown" && canChange && (
          <AppLink
            href={`/cards/${card.id}/edit`}
            className="-my-3 inline-flex min-h-11 items-center rounded-md font-semibold text-(--tone-fg) underline underline-offset-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-current"
          >
            Add expiry
          </AppLink>
        )}
      </div>
    </div>
  );
}

/**
 * What the till needs (spec §3.3 step 2), on one white panel, as on the back of
 * the plastic card: the barcode (tap for full screen), the number with Copy, and
 * the PIN. White in both themes, so the barcode never floats in a dark box. A
 * card with no number shows its front photo in the barcode's place, when
 * there's a connection to fetch it.
 */
export function PayPanel({ card, onExpand, online, pinRow }: { card: CardWithBalance; onExpand: () => void; online: boolean; pinRow?: ReactNode }) {
  const front = card.photos.find((photo) => photo.side === "front");
  return (
    <div data-theme="light" className="flex flex-col divide-y divide-border-subtle overflow-hidden rounded-xl bg-white text-fg-normal shadow-lg">
      {card.number !== null ? (
        <>
          {card.barcode !== "none" && <Barcode format={card.barcode} value={card.number} onExpand={onExpand} />}
          <NumberLine number={card.number} big={card.barcode === "none"} />
        </>
      ) : front !== undefined && online ? (
        <figure className="flex flex-col">
          <img src={photoUrl(front.id)} alt={`Front of the ${card.merchant} card`} className="w-full object-cover" />
          <figcaption className="px-4 py-3 text-fg-subtle text-sm">No number saved: show this at the register.</figcaption>
        </figure>
      ) : (
        <p className="px-6 py-8 text-center text-fg-subtle">
          {front !== undefined
            ? "No number saved. Its photo needs a connection, so show the voucher itself."
            : "No number saved. Show the voucher itself, or add the number with Edit."}
        </p>
      )}
      {pinRow}
    </div>
  );
}

function NumberLine({ number, big }: { number: string; big: boolean }) {
  return (
    <div className="flex items-center gap-2 py-1.5 pr-1.5 pl-4 @max-narrow:flex-wrap @max-narrow:gap-0">
      <p className={cn("min-w-0 flex-1 break-words font-mono tabular-nums @max-narrow:basis-full", big ? "py-4 text-2xl" : "py-2 text-[0.9375rem]")}>
        <span className="sr-only">Card number </span>
        {groupNumber(number)}
      </p>
      <Button
        type="button"
        variant="ghost"
        intent="neutral"
        size="lg"
        className="h-11 shrink-0 gap-1.5 px-3 @max-narrow:-ml-3"
        onClick={async () => {
          const copied = await copyText(number);
          toast(copied ? { title: "Number copied" } : { intent: "danger", title: "Couldn't copy the number", children: "Copy it by hand from the screen." });
        }}
      >
        <CopyIcon size={18} />
        Copy
      </Button>
    </div>
  );
}
