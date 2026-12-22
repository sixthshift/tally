import { toast } from "@sixthshift/design-system/overlay";
import { useNavigate } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useWriteAccess } from "../../../client/access";
import { editCard } from "../../../client/cards";
import { lastSyncedCard, syncNow, useCard, useSnapshot } from "../../../client/data";
import { OfflineError } from "../../../client/online";
import { CARD_GONE, problemText } from "../../../client/problem";
import { AppShell } from "../../../components/shell/AppShell";
import { LocalGate } from "../../../components/shell/LocalGate";
import type { CardPatch } from "../../../domain/card";
import { CardForm } from "../components/CardForm";
import { merchantSuggestions, toPatch, valuesOf } from "../components/formRules";
import { MissingCard } from "../components/MissingCard";
import { savePhotos } from "../components/savePhotos";
import { Route } from "./route";

export function EditCardPage() {
  const { id } = Route.useParams();
  return (
    <AppShell title="Edit card" back={{ href: `/cards/${id}` }}>
      <LocalGate>
        <EditCard id={id} />
      </LocalGate>
    </AppShell>
  );
}

function EditCard({ id }: { id: string }) {
  const card = useCard(id);
  const { cards, wallets } = useSnapshot();
  const access = useWriteAccess();
  const navigate = useNavigate();
  const merchants = useMemo(() => merchantSuggestions(cards), [cards]);
  // Read once: a sync landing mid-edit mustn't reset what's being typed. What
  // changed is judged against this too, so saving never puts back a field
  // (an expiry date, say) that someone else has set since.
  const [opened] = useState(card);
  const [initial] = useState(() => (card === undefined ? undefined : valuesOf(card)));
  // What each failed save sent: it may have reached the server with only its reply lost.
  const sent = useRef<CardPatch[]>([]);

  if (card === undefined || opened === undefined || initial === undefined) return <MissingCard />;
  return (
    <div className="flex flex-col gap-4">
      <p className="px-1 text-fg-subtle text-sm">The balance changes only through spends, top-ups and balance checks, so it isn't here.</p>
      <CardForm
        mode="edit"
        initial={initial}
        card={card}
        wallets={wallets}
        merchants={merchants}
        online={access.online}
        submitLabel="Save changes"
        blockedReason={access.changeReason === undefined ? undefined : `Editing a card ${access.signedOut ? "needs you signed in" : "needs a connection"}.`}
        onSubmit={async (values, photos) => {
          // After a failed save, find out what the server holds before deciding what to put back.
          if (sent.current.length > 0) await syncNow();
          const result = toPatch(values, opened, { sent: sent.current, latest: lastSyncedCard(card.id) ?? opened });
          if (!result.ok) return { errors: result.errors };
          try {
            if (Object.keys(result.patch).length > 0) await editCard(card.id, result.patch);
            const photoProblem = await savePhotos(card.id, photos);
            if (photoProblem !== undefined) toast({ intent: "danger", title: "Changes saved, but not every photo", children: photoProblem });
            await syncNow();
            await navigate({ to: "/cards/$id", params: { id: card.id }, replace: true });
            return undefined;
          } catch (error) {
            // OfflineError: refused on the phone, so nothing was sent.
            if (!(error instanceof OfflineError)) sent.current.push(result.patch);
            return { problem: problemText(error, CARD_GONE) };
          }
        }}
      />
    </div>
  );
}
