// The spend, top-up and check sheets' behaviour on a card's page (spec §3.3
// steps 4–5, §3.4): which one is open, and what Save does. Saving is local
// and instant: the entry joins the outbox, the sheet closes, and the toast
// offers Undo for eight seconds. Nothing here waits on the network. If the
// phone can't store the entry it is still logged and sent, and the toast warns:
// asking for another try would log it twice.
import { toast, toastStore } from "@sixthshift/design-system/overlay";
import { useRef, useState } from "react";
import { currentHistory, EntryRefusedError, logEntry, onRejected, onSavedToDeleted } from "../../../../client/data";
import { showEntryNotice, showEntryToast } from "../../../../components/card/entryToast";
import { gapText } from "../../../../components/card/HistoryList";
import type { SpendSheetKind, SpendSheetSave } from "../../../../components/card/SpendSheet";
import { TOAST_FULL_WIDTH_CLASS } from "../../../../components/shell/AppShell";
import type { CardWithBalance } from "../../../../domain/card";
import { balanceOf } from "../../../../domain/ledger";
import { formatCents } from "../../../../lib/money";

const UNDONE: Record<SpendSheetKind, string> = { spend: "Spend undone", topup: "Top up undone", check: "Balance check undone" };

/** The balance an entry leaves, from the balance before it. */
export function balanceAfter(kind: SpendSheetKind, before: number, amountCents: number): number {
  if (kind === "spend") return before - amountCents;
  if (kind === "topup") return before + amountCents;
  return amountCents;
}

/** What a check just logged found, or undefined with nothing to compare it with (spec §3.4). */
function checkDetail(cardId: string, entryId: string, currency: string): string | undefined {
  const gapCents = currentHistory(cardId).find((row) => row.id === entryId)?.gapCents ?? null;
  if (gapCents === null) return undefined;
  if (gapCents === 0) return "Just what Tally expected.";
  return `${gapText(gapCents, currency)}. That's counted now, so there's nothing more to log.`;
}

/** `onLogged` is called as the sheet closes on a saved entry, not when it's cancelled. */
export function useEntrySheet(card: CardWithBalance | undefined, onLogged: () => void) {
  const [kind, setKind] = useState<SpendSheetKind | null>(null);
  const [problem, setProblem] = useState<string | undefined>();
  // While a save is in flight, Save is off. The ref catches a second tap in
  // the same moment, before React has drawn the disabled button.
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const open = (next: SpendSheetKind) => {
    setProblem(undefined);
    setKind(next);
  };
  const close = () => setKind(null);

  const save = async ({ amountCents, note }: SpendSheetSave) => {
    if (card === undefined || kind === null || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    const entryKind = kind;
    const before = card.balanceCents;
    try {
      const entry = await logEntry({ cardId: card.id, kind: entryKind, amountCents, note });
      setKind(null);
      onLogged();
      const after = balanceAfter(entryKind, before, amountCents);
      const handle = showEntryToast({
        saved: entry.saved,
        deltaCents: after - before,
        balanceCents: after,
        currency: card.currency,
        title: entryKind === "check" ? `Balance set to ${formatCents(after, card.currency)}` : undefined,
        detail: entryKind === "check" ? checkDetail(card.id, entry.id, card.currency) : undefined,
        onUndo: () => {
          logEntry({ cardId: card.id, kind: "void", amountCents: 0, refEntryId: entry.id })
            // Worked out again: a sync since may have brought someone else's entries.
            .then((undo) => showEntryNotice(`${UNDONE[entryKind]} · ${formatCents(balanceOf(currentHistory(card.id)), card.currency)} left`, undo.saved))
            .catch((error: unknown) =>
              toast({
                intent: "danger",
                className: TOAST_FULL_WIDTH_CLASS,
                title: "Couldn't undo",
                children: error instanceof Error ? error.message : undefined,
              })
            );
        },
      });
      // Refused by the server while Undo is still on offer, or its card turns out
      // to be deleted: the root's own toast says so, and this one must not go
      // on saying "$25.00 left", with an Undo for a card that's gone.
      const closeIfGone = (gone: readonly { entry: { id: string } }[]) => {
        if (gone.some((one) => one.entry.id === entry.id)) handle.close();
      };
      const stops = [onRejected(closeIfGone), onSavedToDeleted(closeIfGone)];
      // Until the toast has gone, however long it waited behind a panel.
      const unsubscribe = toastStore.subscribe(() => {
        if (toastStore.snapshot().some((shown) => shown.id === handle.id)) return;
        unsubscribe();
        for (const stop of stops) stop();
      });
    } catch (error) {
      setProblem(error instanceof EntryRefusedError ? error.message : "That couldn't be logged.");
      // Signed out through another tab: the card, and this sheet with it, is about to go.
      if (error instanceof EntryRefusedError && error.reason === "signed_out") {
        toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: "That wasn't logged", children: "Sign in, then log it again." });
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return { kind, problem, busy, open, close, save };
}
