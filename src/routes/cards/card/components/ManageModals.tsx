import { Button } from "@sixthshift/design-system/button";
import { Message } from "@sixthshift/design-system/message";
import { Modal } from "@sixthshift/design-system/modal";
import { useState } from "react";
import { moveCardTo, removeCard } from "../../../../client/cards";
import { CARD_GONE, problemText } from "../../../../client/problem";
import { WRAP_XL } from "../../../../components/ui/narrow";
import { type CardWithBalance, cardName } from "../../../../domain/card";
import type { WalletView } from "../../../../domain/wallet";
import { formatCents } from "../../../../lib/money";

/** The server says the same whether the card or the wallet has gone. */
const CARD_OR_WALLET_GONE = "The card or that wallet isn't here any more. One of them may have been deleted, or you may have lost access.";

function useBusy(gone: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const run = async (step: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await step();
    } catch (error) {
      setProblem(problemText(error, gone));
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, run };
}

/** Delete, after a confirmation that names the card (spec §3.4). */
export function DeleteCardModal({ card, onClose, onDeleted }: { card: CardWithBalance; onClose: () => void; onDeleted: () => void }) {
  const { busy, problem, run } = useBusy(CARD_GONE);
  return (
    <Modal size="md" className="@container" onOpenChange={(open) => !open && onClose()} closable>
      <Modal.Header>
        <h2 className="font-semibold text-lg">Delete {cardName(card)}?</h2>
      </Modal.Header>
      <Modal.Body className="flex flex-col gap-3">
        <p>
          It still holds <span className="tabular-nums">{formatCents(card.balanceCents, card.currency)}</span>. Deleting takes it and its history off every
          device in the wallet. Anyone in the wallet now can restore it from the archive.
        </p>
        <p className="text-fg-subtle text-sm">If it's just used up, Archive keeps it out of the way instead.</p>
        {problem !== undefined && (
          <Message intent="danger" role="alert">
            {problem}
          </Message>
        )}
      </Modal.Body>
      <Modal.Footer className="flex-col-reverse gap-2 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end [&_.btn]:w-full sm:[&_.btn]:w-auto">
        <Button type="button" variant="ghost" intent="neutral" size="xl" className={`${WRAP_XL} sm:shrink-0`} onClick={onClose} disabled={busy}>
          Keep it
        </Button>
        <Button
          type="button"
          variant="solid"
          intent="danger"
          size="xl"
          className={WRAP_XL}
          loading={busy}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await removeCard(card.id);
              onDeleted();
            })
          }
        >
          Delete {card.merchant}
        </Button>
      </Modal.Footer>
    </Modal>
  );
}

/** Move to another wallet you belong to (spec §3.4): one button per wallet. */
export function MoveCardModal({
  card,
  wallets,
  onClose,
  onMoved,
}: {
  card: CardWithBalance;
  wallets: readonly WalletView[];
  onClose: () => void;
  onMoved: (wallet: WalletView) => void;
}) {
  const { busy, problem, run } = useBusy(CARD_OR_WALLET_GONE);
  const others = wallets.filter((wallet) => wallet.id !== card.walletId);
  return (
    <Modal size="md" className="@container" onOpenChange={(open) => !open && onClose()} closable>
      <Modal.Header>
        <h2 className="font-semibold text-lg">Move {card.merchant}</h2>
      </Modal.Header>
      <Modal.Body className="flex flex-col gap-3">
        <p className="text-fg-subtle text-sm">Its history and photos go with it. Only people in the new wallet will see it.</p>
        <div className="flex flex-col gap-2">
          {others.map((wallet) => (
            <Button
              key={wallet.id}
              type="button"
              variant="outline"
              intent="neutral"
              size="xl"
              className={`${WRAP_XL} justify-start px-4 text-left`}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await moveCardTo(card.id, wallet.id);
                  onMoved(wallet);
                })
              }
            >
              Move to {wallet.name}
            </Button>
          ))}
        </div>
        {problem !== undefined && (
          <Message intent="danger" role="alert">
            {problem}
          </Message>
        )}
      </Modal.Body>
      <Modal.Footer className="pb-[max(1rem,env(safe-area-inset-bottom))] sm:justify-end [&_.btn]:w-full sm:[&_.btn]:w-auto">
        <Button type="button" variant="ghost" intent="neutral" size="xl" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
