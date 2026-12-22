// Bringing a deleted card back (spec §3.4), from the message after a delete or
// from the deleted cards. Says how it went either way.
import { toast } from "@sixthshift/design-system/overlay";
import { bringBackCard } from "../../../client/cards";
import { problemText } from "../../../client/problem";
import { showEntryNotice } from "../../../components/card/entryToast";
import { TOAST_FULL_WIDTH_CLASS } from "../../../components/shell/AppShell";

/** Not that it was deleted, which it was: you've left its wallet, the wallet is gone, or someone restored it and moved it away. */
const GONE = "It isn't in any of your wallets any more.";

/** Never rejects. */
export async function restoreDeleted({ id, merchant }: { id: string; merchant: string }): Promise<void> {
  try {
    await bringBackCard(id);
    showEntryNotice(`${merchant} restored`, true);
  } catch (error) {
    toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: `Couldn't restore ${merchant}`, children: problemText(error, GONE) });
  }
}
