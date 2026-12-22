import { Badge } from "@sixthshift/design-system/badge";
import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { cn } from "@sixthshift/design-system/utils";
import type { ReactNode } from "react";
import { copyText, photoUrl } from "../../../../client/cards";
import { Barcode } from "../../../../components/barcode/Barcode";
import { BalanceText } from "../../../../components/card/BalanceText";
import { SMALL_BADGE, StatusBadge } from "../../../../components/card/StatusBadge";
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

/**
 * The top of a card's page (spec §3.3 step 2): what the register needs,
 * above the fold. The balance, large and monospaced; then the barcode (tap
 * for full screen), the number with Copy, and the PIN's row. A card with no
 * number shows its front photo in the barcode's place, when there's a
 * connection to fetch it.
 */
export function CardFace({
  card,
  walletName,
  onExpand,
  online,
  canChange,
  pinRow,
}: {
  card: CardWithBalance;
  walletName?: string;
  onExpand: () => void;
  online: boolean;
  /** Editing works now, so a missing expiry links to it. */
  canChange: boolean;
  /** Sits directly under the number. */
  pinRow?: ReactNode;
}) {
  const front = card.photos.find((photo) => photo.side === "front");
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5 px-1">
        {/* The top bar keeps two lines of a name; a longer one is given whole here. */}
        {card.merchant.length > NARROW_BAR && (
          <p className={cn("break-words font-medium text-fg-normal", card.merchant.length <= 40 && "hidden @max-narrow:block")}>{card.merchant}</p>
        )}
        {(card.label !== null || walletName !== undefined || card.status !== "active") && (
          <div className="flex flex-wrap items-center gap-2 text-fg-subtle text-sm">
            <StatusBadge status={card.status} daysToExpiry={card.daysToExpiry} />
            {card.label !== null && <span className="min-w-0 break-words">{card.label}</span>}
            {walletName !== undefined && (
              <Badge variant="outline" intent="neutral" size="sm" className={SMALL_BADGE}>
                {walletName}
              </Badge>
            )}
          </div>
        )}
        <BalanceText cents={card.balanceCents} currency={card.currency} data-testid="balance" />
        <div className="flex flex-wrap items-center gap-x-3">
          <p
            className={
              card.status === "expired"
                ? "font-medium text-fg-danger text-sm"
                : card.status === "expiring"
                  ? "font-medium text-fg-warning text-sm"
                  : "text-fg-subtle text-sm"
            }
          >
            {expiryText(card)}
          </p>
          {expiryOf(card) === "unknown" && canChange && (
            <AppLink
              href={`/cards/${card.id}/edit`}
              className="-my-3 inline-flex min-h-11 items-center rounded-md font-medium text-fg-brand text-sm underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              Add expiry
            </AppLink>
          )}
        </div>
      </div>

      {card.number !== null ? (
        <div className="flex flex-col gap-2">
          {card.barcode !== "none" && <Barcode format={card.barcode} value={card.number} onExpand={onExpand} showNumber={false} />}
          <NumberLine number={card.number} big={card.barcode === "none"} />
        </div>
      ) : front !== undefined && online ? (
        <figure className="flex flex-col gap-1.5">
          <img src={photoUrl(front.id)} alt={`Front of the ${card.merchant} card`} className="w-full rounded-lg border border-border-subtle object-cover" />
          <figcaption className="px-1 text-fg-subtle text-sm">No number saved: show this at the register.</figcaption>
        </figure>
      ) : (
        <p className="rounded-lg border border-border-normal border-dashed px-4 py-5 text-center text-fg-subtle text-sm">
          {front !== undefined
            ? "No number saved. Its photo needs a connection, so show the voucher itself."
            : "No number saved. Show the voucher itself, or add the number with Edit."}
        </p>
      )}
      {pinRow !== undefined && <div className="-mt-2 rounded-lg bg-bg-normal">{pinRow}</div>}
    </div>
  );
}

/** The most letters of a name sure to fit the top bar's two lines with large text. */
const NARROW_BAR = 16;

function NumberLine({ number, big }: { number: string; big: boolean }) {
  const grouped = groupNumber(number);
  return (
    <div className="flex items-center gap-2 rounded-lg bg-bg-normal pl-4 @max-narrow:flex-wrap @max-narrow:gap-0">
      <p
        className={
          big
            ? "min-w-0 flex-1 break-words @max-narrow:basis-full py-3 font-mono text-2xl tabular-nums tracking-wider"
            : "min-w-0 flex-1 break-words @max-narrow:basis-full py-2 font-mono text-lg tabular-nums tracking-wider"
        }
      >
        <span className="sr-only">Card number </span>
        {grouped}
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
