import { cn } from "@sixthshift/design-system/utils";
import type { HistoryRow } from "../../client/store/view";
import type { AuditView, Departure } from "../../domain/sync";
import { formatDate, formatRelative } from "../../lib/dates";
import { formatCents, formatDelta } from "../../lib/money";
import { LockIcon } from "../ui/icons";
import { cardTone } from "./tone";

export type HistoryListProps = {
  /** A card's rows from `entriesFor`, or several cards' for Activity. Voids aren't lines: they mark the row they cancel. */
  rows: readonly HistoryRow[];
  /** Security events on the card (spec §7.3), shown as quieter lines between the entries. */
  audits?: readonly AuditView[];
  /** Cards deleted or moved out of sight (spec §3.6), for Activity and Home's search. */
  departures?: readonly Departure[];
  /** The signed-in person, whose own lines say "You". */
  meId?: string;
  /** Each line's card, for the Activity page's list across cards: its name is shown and its currency used. Omit on a card's own page. */
  cardOf?: (cardId: string) => { merchant: string; currency: string } | undefined;
  currency?: string;
  /** The moment "2 h ago" is measured from. Default: now. */
  now?: Date;
  /** Shown when there are no lines. */
  emptyText?: string;
  /**
   * Offers Undo on every line not already undone (spec §3.4): a void, saved
   * on the phone like any entry. Omit for a list that can't undo, such as Activity.
   */
  onUndo?: (row: HistoryRow) => void;
  /** Turns the Undo buttons off, with the reason read out beside them: signed out. */
  undoDisabled?: boolean;
};

type Line =
  | { type: "entry"; at: string; row: HistoryRow }
  | { type: "audit"; at: string; audit: AuditView }
  | { type: "departure"; at: string; departure: Departure };

const KIND_TITLES: Record<Exclude<HistoryRow["kind"], "void">, string> = { spend: "Spend", topup: "Top up", check: "Balance check" };

/** What a check found against what Tally expected: "$12.60 less than expected". Not for a gap of 0. */
export function gapText(gapCents: number, currency: string): string {
  return `${formatCents(Math.abs(gapCents), currency)} ${gapCents < 0 ? "less" : "more"} than expected`;
}

/** The amount as the line shows it: the change for a spend or top up, the balance found for a check. */
function entryAmount(row: HistoryRow, currency: string): string {
  if (row.kind === "spend") return formatDelta(-row.amountCents, currency);
  if (row.kind === "topup") return formatDelta(row.amountCents, currency);
  return formatCents(row.amountCents, currency);
}

/** An audit line as a sentence: "PIN revealed by Sam". */
export function auditText(audit: Pick<AuditView, "action">, by: string): string {
  switch (audit.action) {
    case "reveal_pin":
      return `PIN revealed by ${by}`;
    case "reveal_pin_refused":
      return `PIN reveal refused for ${by}: too many tries`;
    case "move_card":
      return `Moved here by ${by}`;
    case "delete_card":
      return `Deleted by ${by}`;
    case "restore_card":
      return `Restored by ${by}`;
  }
}

/** Where a card went, for people who can't see it: "Ann deleted Myer (Birthday)". The other wallet is never named. */
export function departureText({ action, name }: Pick<Departure, "action" | "name">, by: string): string {
  return action === "delete_card" ? `${by} deleted ${name}` : `${by} moved ${name} to a wallet you're not in`;
}

function When({ at, now }: { at: string; now: Date | undefined }) {
  return (
    <time dateTime={at} title={formatDate(at)}>
      {formatRelative(at, now)}
    </time>
  );
}

function EntryLine({
  row,
  by,
  undoneBy,
  cardName,
  currency,
  now,
  onUndo,
  undoDisabled,
}: {
  row: HistoryRow;
  by: string;
  undoneBy: string | undefined;
  cardName?: string;
  currency: string;
  now: Date | undefined;
  onUndo?: (row: HistoryRow) => void;
  undoDisabled?: boolean;
}) {
  const title = row.starting ? "Starting balance" : KIND_TITLES[row.kind as keyof typeof KIND_TITLES];
  const amount = entryAmount(row, currency);
  const amountTone = row.voided ? "text-fg-subtle" : row.kind === "topup" ? "text-fg-success" : row.kind === "check" ? "text-fg-subtle" : "text-fg-normal";
  return (
    <li className="flex items-start gap-3 py-3 @max-narrow:flex-wrap @max-narrow:gap-y-1">
      {cardName !== undefined && <span aria-hidden="true" {...cardTone(cardName, "active", "mt-1 h-6 w-9 shrink-0 rounded-sm @max-narrow:hidden")} />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 @max-narrow:basis-full">
        <p className={cn("break-words font-medium text-fg-normal", row.voided && "text-fg-subtle")}>
          {row.voided ? <del>{cardName ?? title}</del> : (cardName ?? title)}
          {row.voided && <span className="ml-2 font-normal text-fg-subtle text-sm">{undoneBy === undefined ? "Undone" : `Undone by ${undoneBy}`}</span>}
        </p>
        <p className="text-fg-subtle text-sm">
          {cardName !== undefined && <>{title} · </>}
          {by} · <When at={row.occurredAt} now={now} />
          {row.pending && <> · Waiting to send</>}
        </p>
        {/* "Already counted", or someone logs the forgotten spend now and it is taken off twice (spec §3.4). */}
        {row.gapCents !== null && row.gapCents !== 0 && (
          <p className="text-fg-subtle text-sm tabular-nums">{gapText(row.gapCents, currency)} · already counted</p>
        )}
        {row.note !== null && <p className={cn("break-words text-fg-normal text-sm", row.voided && "text-fg-subtle line-through")}>{row.note}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end">
        <span className={cn("font-semibold tabular-nums", amountTone)}>{row.voided ? <del>{amount}</del> : amount}</span>
        {onUndo !== undefined && !row.voided && (
          <button
            type="button"
            disabled={undoDisabled}
            onClick={() => onUndo(row)}
            aria-label={`Undo ${title.toLowerCase()} of ${amount}`}
            className="-my-1.5 -mr-2 flex min-h-11 cursor-pointer items-center rounded-md px-2 font-medium text-fg-brand text-sm hover:bg-bg-subtle-hovered focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:text-fg-subtle"
          >
            Undo
          </button>
        )}
      </div>
    </li>
  );
}

function AuditLine({ audit, by, cardName, now }: { audit: AuditView; by: string; cardName?: string; now: Date | undefined }) {
  return (
    <li className="flex items-center gap-2 py-2.5 text-fg-subtle text-sm">
      <LockIcon size={16} />
      <span className="min-w-0">
        {cardName !== undefined && <>{cardName} · </>}
        {auditText(audit, by)} · <When at={audit.at} now={now} />
      </span>
    </li>
  );
}

function DepartureLine({ departure, by, now }: { departure: Departure; by: string; now: Date | undefined }) {
  return (
    <li className="break-words py-2.5 text-fg-subtle text-sm">
      {departureText(departure, by)} · <When at={departure.at} now={now} />
    </li>
  );
}

/**
 * A card's history (spec §3.4), newest first: each entry's amount, who, when and
 * note, undone entries struck through, entries not yet sent marked so, and PIN
 * reveals as quieter lines between them. Sorted here, so callers can pass rows
 * and audits in any order. Across cards, also where a missing one went.
 */
export function HistoryList({
  rows,
  audits = [],
  departures = [],
  meId,
  cardOf,
  currency = "AUD",
  now,
  emptyText = "Nothing logged yet.",
  onUndo,
  undoDisabled,
}: HistoryListProps) {
  const who = (id: string, name: string) => (meId !== undefined && id === meId ? "You" : name);
  const lines: Line[] = [
    ...rows.filter((row) => row.kind !== "void").map((row): Line => ({ type: "entry", at: row.occurredAt, row })),
    ...audits.map((audit): Line => ({ type: "audit", at: audit.at, audit })),
    ...departures.map((departure): Line => ({ type: "departure", at: departure.at, departure })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (lines.length === 0) return <p className="py-3 text-fg-subtle text-sm">{emptyText}</p>;
  return (
    <ol className="flex flex-col divide-y divide-border-subtle">
      {lines.map((line) =>
        line.type === "entry" ? (
          <EntryLine
            key={line.row.id}
            row={line.row}
            by={who(line.row.createdBy, line.row.createdByName)}
            undoneBy={line.row.voidedBy === undefined ? undefined : who(line.row.voidedById ?? "", line.row.voidedBy)}
            onUndo={onUndo}
            undoDisabled={undoDisabled}
            cardName={cardOf?.(line.row.cardId)?.merchant}
            currency={cardOf?.(line.row.cardId)?.currency ?? currency}
            now={now}
          />
        ) : line.type === "departure" ? (
          <DepartureLine key={line.departure.id} departure={line.departure} by={who(line.departure.userId, line.departure.userName)} now={now} />
        ) : (
          <AuditLine
            key={line.audit.id}
            audit={line.audit}
            // "You" everywhere, as at the start of a line: "PIN revealed by You", "Undone by You".
            by={who(line.audit.userId, line.audit.userName)}
            cardName={cardOf?.(line.audit.cardId)?.merchant}
            now={now}
          />
        )
      )}
    </ol>
  );
}
