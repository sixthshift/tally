// Undo from a card's History (spec §3.4, §5): any member may undo any entry
// that isn't undone already. It's a void, saved on the phone at once and sent
// with the next sync, so it works offline like a spend. A balance check is
// asked about first: undoing one can move the balance a long way, and the
// row is easy to mistake for a spend's.
import { toast } from "@sixthshift/design-system/overlay";
import { useState } from "react";
import { EntryRefusedError, logEntry } from "../../../../client/data";
import type { HistoryRow } from "../../../../client/store/view";
import { showEntryNotice } from "../../../../components/card/entryToast";
import { TOAST_FULL_WIDTH_CLASS } from "../../../../components/shell/AppShell";

const UNDONE: Record<string, string> = { spend: "Spend undone", topup: "Top up undone", check: "Balance check undone" };

export function useHistoryUndo(cardId: string) {
  // The balance check waiting for its confirmation, if any.
  const [confirming, setConfirming] = useState<HistoryRow | undefined>();

  const undo = async (row: HistoryRow) => {
    try {
      const { saved } = await logEntry({ cardId, kind: "void", amountCents: 0, refEntryId: row.id });
      showEntryNotice(row.starting ? "Starting balance undone" : (UNDONE[row.kind] ?? "Undone"), saved);
    } catch (error) {
      toast({
        intent: "danger",
        className: TOAST_FULL_WIDTH_CLASS,
        title: "Couldn't undo",
        children: error instanceof EntryRefusedError ? error.message : "That couldn't be logged.",
      });
    }
  };

  return {
    confirming,
    /** Undo `row`, asking first when it's a balance check. */
    request: (row: HistoryRow) => (row.kind === "check" ? setConfirming(row) : void undo(row)),
    confirm: async () => {
      if (confirming) await undo(confirming);
    },
    cancel: () => setConfirming(undefined),
  };
}
