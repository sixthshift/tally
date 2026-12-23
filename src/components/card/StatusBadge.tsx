import type { CardStatus } from "../../domain/ledger";

export type StatusBadgeProps = {
  status: CardStatus;
  /** Days until the card expires; 0 is today. Read only for `expiring`. */
  daysToExpiry?: number | null;
};

/** The design system's small badge is 10px whatever the text size. This is the same size, and grows with the text. */
export const SMALL_BADGE = "text-[0.625rem]";

type BadgeCopy = { intent: "neutral" | "warning" | "danger"; text: string; spoken?: string };

/**
 * What each state looks like (spec §10): warning for expiring within 30 days,
 * danger for expired, neutral for used up or archived. An active card has no
 * badge, since that is the normal case and the list should stay quiet.
 */
export function statusBadgeCopy(status: CardStatus, daysToExpiry?: number | null): BadgeCopy | null {
  switch (status) {
    case "active":
      return null;
    case "expiring": {
      if (daysToExpiry === undefined || daysToExpiry === null) return { intent: "warning", text: "Expiring soon" };
      if (daysToExpiry <= 0) return { intent: "warning", text: "Expires today" };
      const text = daysToExpiry === 1 ? "1 day" : `${daysToExpiry} days`;
      // "12 days left" is clear beside a card; read aloud on its own it needs its subject.
      return { intent: "warning", text: `${text} left`, spoken: `Expires in ${text}` };
    }
    case "expired":
      return { intent: "danger", text: "Expired" };
    case "empty":
      return { intent: "neutral", text: "Used up" };
    case "archived":
      return { intent: "neutral", text: "Archived" };
  }
}

/** The card's state as a small pill, made to sit on a card. Renders nothing for an active card. */
export function StatusBadge({ status, daysToExpiry }: StatusBadgeProps) {
  const copy = statusBadgeCopy(status, daysToExpiry);
  if (copy === null) return null;
  return (
    <span data-intent={copy.intent} className="card-pill whitespace-nowrap rounded-full px-2 py-0.5 font-semibold text-xs">
      {copy.spoken === undefined ? (
        copy.text
      ) : (
        <>
          <span className="sr-only">{copy.spoken}</span>
          <span aria-hidden="true">{copy.text}</span>
        </>
      )}
    </span>
  );
}
