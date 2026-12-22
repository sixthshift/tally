import { Button } from "@sixthshift/design-system/button";
import { toast } from "@sixthshift/design-system/overlay";
import { useId, useState } from "react";
import { problemText } from "../../../client/problem";
import { useDeletedWallets, walletActions } from "../../../client/settings";
import { showEntryNotice } from "../../../components/card/entryToast";
import { TOAST_FULL_WIDTH_CLASS } from "../../../components/shell/AppShell";
import { DataCard } from "../../../components/shell/Section";
import { WRAP_LG } from "../../../components/ui/narrow";
import type { DeletedWalletView } from "../../../domain/wallet";
import { formatDate, formatRelative } from "../../../lib/dates";

/** Bring a deleted wallet back, from the message after a delete or from the list, and say how it went. Never rejects. */
export async function restoreDeletedWallet({ id, name }: { id: string; name: string }): Promise<void> {
  try {
    await walletActions.restore(id);
    showEntryNotice(`${name} restored`, true);
  } catch (error) {
    // Anyone who still owned it could have, restored already or not.
    const reason = problemText(error, "You're not one of its owners any more.");
    toast({ intent: "danger", className: TOAST_FULL_WIDTH_CLASS, title: `Couldn't restore ${name}`, children: reason });
  }
}

const cardsIn = (count: number) => (count === 0 ? "No cards" : count === 1 ? "1 card" : `${count} cards`);

/** The end of Settings › Wallets (spec §3.8): the deleted wallets you can restore. Nothing at all without a connection, or with none. */
export function DeletedWallets({ canChange, onRestored }: { canChange: boolean; onRestored: () => void }) {
  const { wallets, error, reload } = useDeletedWallets(canChange);
  const [restoring, setRestoring] = useState<string>();
  const headingId = useId();

  const restore = async (wallet: DeletedWalletView) => {
    setRestoring(wallet.id);
    await restoreDeletedWallet(wallet);
    await reload();
    setRestoring(undefined);
    // Its row goes, and the button that had focus with it.
    onRestored();
  };

  if (!canChange) return null;
  if (wallets.length === 0) return error === undefined ? null : <p className="px-1 text-fg-subtle text-sm">Couldn't check for deleted wallets. {error}</p>;
  return (
    <div className="flex flex-col gap-2">
      <h3 id={headingId} className="px-1 font-medium text-sm">
        Deleted wallets
      </h3>
      <p className="px-1 text-fg-subtle text-sm">Restoring a wallet brings back its cards, for everyone who was in it.</p>
      <DataCard>
        <ul aria-labelledby={headingId} className="flex flex-col divide-y divide-border-subtle">
          {wallets.map((wallet) => (
            <li key={wallet.id} className="flex items-center gap-3 px-4 py-3 @max-narrow:flex-wrap">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 @max-narrow:basis-full">
                <p className="break-words font-medium">{wallet.name}</p>
                <p className="text-fg-subtle text-sm">
                  {cardsIn(wallet.cardCount)} · Deleted{" "}
                  <time dateTime={wallet.deletedAt} title={formatDate(wallet.deletedAt)}>
                    {formatRelative(wallet.deletedAt)}
                  </time>
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                intent="neutral"
                size="lg"
                className={WRAP_LG}
                aria-label={`Restore ${wallet.name}`}
                loading={restoring === wallet.id}
                disabled={restoring !== undefined}
                onClick={() => void restore(wallet)}
              >
                Restore
              </Button>
            </li>
          ))}
        </ul>
      </DataCard>
    </div>
  );
}
