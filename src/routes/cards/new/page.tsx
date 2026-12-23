import { toast } from "@sixthshift/design-system/overlay";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useWriteAccess } from "../../../client/access";
import { addCard, lastWalletId, rememberWallet } from "../../../client/cards";
import { useSnapshot } from "../../../client/data";
import { problemText } from "../../../client/problem";
import { AppShell } from "../../../components/shell/AppShell";
import { LocalGate } from "../../../components/shell/LocalGate";
import { NoWallet } from "../../../components/shell/NoWallet";
import { CardForm } from "../components/CardForm";
import { emptyValues, merchantSuggestions, toNewCard } from "../components/formRules";
import { savePhotos } from "../components/savePhotos";

export function NewCardPage() {
  return (
    <AppShell title="Add card" back={{ href: "/" }} current="cards" wide>
      <LocalGate>
        <NewCard />
      </LocalGate>
    </AppShell>
  );
}

function NewCard() {
  const { cards, wallets } = useSnapshot();
  const access = useWriteAccess();
  const navigate = useNavigate();
  const merchants = useMemo(() => merchantSuggestions(cards), [cards]);
  const noWallet = wallets.length === 0;
  // Once there's a form, it stays, with what was typed, even if the last wallet goes.
  const [opened, setOpened] = useState(!noWallet);
  if (!opened && !noWallet) setOpened(true);
  if (!opened) return <NoWallet />;
  // The last wallet used, while you're still in it; else the first.
  const remembered = lastWalletId();
  const walletId = wallets.find((wallet) => wallet.id === remembered)?.id ?? wallets[0]?.id ?? "";

  return (
    <CardForm
      mode="add"
      initial={emptyValues(walletId)}
      wallets={wallets}
      merchants={merchants}
      online={access.online}
      submitLabel="Save card"
      blockedReason={
        noWallet
          ? "You're not in a wallet any more, so this card can't be saved."
          : access.changeReason === undefined
            ? undefined
            : `Adding a card ${access.signedOut ? "needs you signed in" : "needs a connection"}. Logging spends doesn't.`
      }
      onSubmit={async (values, photos) => {
        const result = toNewCard(values);
        if (!result.ok) return { errors: result.errors };
        try {
          const card = await addCard(result.input);
          rememberWallet(card.walletId);
          const photoProblem = await savePhotos(card.id, photos);
          if (photoProblem !== undefined) toast({ intent: "danger", title: "Card saved, but not every photo", children: photoProblem });
          await navigate({ to: "/cards/$id", params: { id: card.id }, replace: true });
          return undefined;
        } catch (error) {
          // The sync that follows brings which wallets are left.
          return { problem: problemText(error, "That wallet has gone, so the card wasn't saved.") };
        }
      }}
    />
  );
}
