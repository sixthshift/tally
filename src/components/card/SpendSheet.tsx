import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { TextInput } from "@sixthshift/design-system/text-input";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { formatCents, parseDollars } from "../../lib/money";
import { BottomSheet, EXIT_MS } from "../ui/BottomSheet";
import { AmountKeypad } from "./AmountKeypad";
import { centsToTyped } from "./keypad";

export type SpendSheetKind = "spend" | "topup" | "check";

export type SpendSheetSave = { amountCents: number; note?: string };

export type SpendSheetProps = {
  open: boolean;
  /** Which entry the sheet records (spec §5): a spend, a top up, or a balance check. */
  kind: SpendSheetKind;
  /** Called with the amount in cents and the note, trimmed (omitted when empty). */
  onSave: (entry: SpendSheetSave) => void;
  /** Called on Cancel, Escape and the close button. */
  onCancel: () => void;
  /** The card's current balance: shown for context, and what Whole balance fills in. */
  balanceCents?: number;
  currency?: string;
  /** While true the controls are disabled and Save shows a spinner. */
  busy?: boolean;
  /** Why the last Save was refused (`EntryRefusedError.message`), shown above the buttons. */
  problem?: string;
};

const COPY: Record<SpendSheetKind, { title: string; prompt?: string }> = {
  spend: { title: "Log spend" },
  topup: { title: "Top up" },
  check: { title: "Check balance", prompt: "What does the retailer say is on the card?" },
};

/** Narrower on a sheet under 20rem wide, which is a phone with enlarged text: Cancel and Save stay on one line for longer, and leave more of the keypad showing. */
const FOOTER_BUTTON = "@max-xs:px-3";

/** The amount to save, or null while it isn't one this kind of entry allows. */
function savableCents(kind: SpendSheetKind, typed: string): number | null {
  const cents = typed === "" ? null : parseDollars(typed);
  if (cents === null) return null;
  return kind === "check" ? cents : cents > 0 ? cents : null;
}

/**
 * Ignores the Enter that saved, if it is pressed twice or held down. The sheet
 * catches late taps as it leaves (`EXIT_MS`), but focus goes back to the button
 * that opened it, where another Enter would open it again. Repeats of a held
 * key are ignored for as long as it's down. Returns what to call on saving.
 */
function useLateEnterGuard(): () => void {
  const until = useRef<number>(undefined);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || until.current === undefined) return;
      if (event.repeat || Date.now() < until.current) {
        event.preventDefault();
        event.stopPropagation();
      } else until.current = undefined;
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  return () => {
    until.current = Date.now() + EXIT_MS;
  };
}

/**
 * The sheet behind Log spend, Top up and Check balance (spec §3.3 step 4, §3.4).
 * One component, because the three differ only in their words and in which
 * amounts are allowed: a spend or top up must be more than zero, while a check
 * can record that a card holds exactly $0.00.
 *
 * A bottom sheet (../ui/BottomSheet.tsx): modal, under the thumb, focus on
 * the amount as it opens. On a 390×844 phone the keypad, the note and Save
 * all fit without scrolling.
 *
 * Each opening starts from an empty amount and note.
 */
export function SpendSheet({ open, ...props }: SpendSheetProps) {
  // A fresh form per opening, keyed so the old amount never flashes.
  const [wasOpen, setWasOpen] = useState(open);
  const [opening, setOpening] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening((n) => n + 1);
  }
  return <SpendSheetContent key={opening} open={open} {...props} />;
}

function SpendSheetContent({ open, kind, onSave, onCancel, balanceCents, currency = "AUD", busy = false, problem }: SpendSheetProps) {
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const formId = useId();
  const amountRef = useRef<HTMLOutputElement>(null);
  const guardLateEnter = useLateEnterGuard();
  const copy = COPY[kind];

  const cents = savableCents(kind, typed);
  const valid = cents !== null;
  // What Save would leave, said as it's typed: the quickest way to notice a slipped digit.
  const after = cents === null || balanceCents === undefined || kind === "check" ? undefined : kind === "spend" ? balanceCents - cents : balanceCents + cents;
  // A spend past the balance is allowed (the app may be wrong), but said out loud (spec §5).
  const overspend = kind === "spend" && cents !== null && balanceCents !== undefined && balanceCents >= 0 && cents > balanceCents ? balanceCents - cents : null;

  const save = () => {
    if (!open || cents === null || busy) return;
    const trimmed = note.trim();
    onSave(trimmed === "" ? { amountCents: cents } : { amountCents: cents, note: trimmed });
    guardLateEnter();
  };

  const wholeBalance =
    kind === "spend" && balanceCents !== undefined && balanceCents > 0 ? (
      <Button
        type="button"
        variant="soft"
        intent="brand"
        size="lg"
        className="h-11 rounded-full px-5"
        disabled={busy}
        onClick={(event) => {
          // Drawn before focus moves, so a screen reader arriving at the amount reads the new one.
          flushSync(() => setTyped(centsToTyped(balanceCents)));
          // After a pointer's click (`detail` is 0 from the keyboard), Enter is the sheet's: left here, it would press this again.
          if (event.detail > 0) amountRef.current?.focus();
        }}
      >
        Whole balance
      </Button>
    ) : undefined;

  return (
    <BottomSheet
      open={open}
      onClose={() => !busy && onCancel()}
      title={copy.title}
      initialFocus={amountRef}
      description={
        <>
          {copy.prompt !== undefined && `${copy.prompt} `}
          {balanceCents !== undefined && (
            <>
              Balance <span className="tabular-nums">{formatCents(balanceCents, currency)}</span>
              {after !== undefined && after >= 0 && (
                <>
                  , then <span className="font-semibold text-fg-normal tabular-nums">{formatCents(after, currency)}</span>
                </>
              )}
            </>
          )}
        </>
      }
      footer={
        <>
          <Button type="button" variant="ghost" intent="neutral" size="xl" className={FOOTER_BUTTON} disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="solid"
            intent={valid ? "brand" : "neutral"}
            size="xl"
            className={`${FOOTER_BUTTON} min-w-0 flex-1`}
            disabled={!valid}
            loading={busy}
          >
            Save
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <AmountKeypad value={typed} onChange={setTyped} onEnter={save} currency={currency} shortcut={wholeBalance} disabled={busy} amountRef={amountRef} />
        {overspend !== null && (
          <p className="text-center text-fg-warning text-sm">
            That's more than the balance. Saving leaves it at <span className="whitespace-nowrap tabular-nums">{formatCents(overspend, currency)}</span>, so
            check the balance afterwards.
          </p>
        )}
        <TextInput
          aria-label="Note"
          placeholder="Add a note"
          className="h-12 rounded-xl border-transparent bg-bg-subtle-hovered text-base shadow-none"
          value={note}
          disabled={busy}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
        />
        {problem !== undefined && (
          <Message intent="danger" size="sm" role="alert">
            {problem}
          </Message>
        )}
      </form>
    </BottomSheet>
  );
}
