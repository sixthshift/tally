// The deleted cards you can bring back (spec §3.4). Unlike every other page it
// asks the server each time: the list isn't kept on the phone, so it needs a
// connection, and it is fetched again after each sync in case someone else has
// deleted or restored one.
import { Button } from "@sixthshift/design-system/button";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWriteAccess } from "../../../client/access";
import { fetchDeletedCards } from "../../../client/cards";
import { useSnapshot, useSyncState } from "../../../client/data";
import { problemText } from "../../../client/problem";
import { BalanceText } from "../../../components/card/BalanceText";
import { AppShell } from "../../../components/shell/AppShell";
import { EmptyState } from "../../../components/shell/EmptyState";
import { LocalGate } from "../../../components/shell/LocalGate";
import { RoutePending } from "../../../components/shell/RouteStates";
import { DataCard } from "../../../components/shell/Section";
import { BinIcon, OfflineIcon } from "../../../components/ui/icons";
import { cardName, type DeletedCardView } from "../../../domain/card";
import { formatDate, formatRelative } from "../../../lib/dates";
import { restoreDeleted } from "../../cards/components/restore";

export function DeletedCardsPage() {
  const { me } = useSnapshot();
  return (
    <AppShell title="Deleted cards" back={{ href: "/archive" }} current="cards">
      <LocalGate>
        {/* Keyed, so a list fetched for one person is never shown to the next. */}
        <DeletedCards key={me?.id} />
      </LocalGate>
    </AppShell>
  );
}

function DeletedCards() {
  const { me, wallets } = useSnapshot();
  const { online, signedOut } = useWriteAccess();
  const { lastSyncedAt } = useSyncState();
  const [cards, setCards] = useState<DeletedCardView[]>();
  const [problem, setProblem] = useState<string>();
  const [restoring, setRestoring] = useState<string>();
  const intro = useRef<HTMLParagraphElement>(null);
  const run = useRef(0);

  const load = useCallback(async () => {
    const mine = ++run.current;
    try {
      const found = await fetchDeletedCards();
      if (run.current !== mine) return;
      setCards(found);
      setProblem(undefined);
    } catch (error) {
      if (run.current !== mine) return;
      setCards(undefined);
      setProblem(problemText(error));
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: each sync, and signing in or out, is a reason to ask again.
  useEffect(() => {
    if (online) void load();
    return () => void run.current++;
  }, [online, signedOut, lastSyncedAt, load]);

  const restore = async (card: DeletedCardView) => {
    setRestoring(card.id);
    await restoreDeleted(card);
    // Its row goes, and the button that had focus with it.
    await load();
    setRestoring(undefined);
    intro.current?.focus();
  };

  if (!online) return <EmptyState icon={<OfflineIcon size={24} />} title="You're offline" body="Deleted cards need a connection." />;
  if (problem !== undefined) {
    return (
      <EmptyState
        title="Couldn't load deleted cards"
        body={problem}
        action={
          <Button type="button" variant="outline" intent="neutral" size="xl" onClick={() => void load()}>
            Try again
          </Button>
        }
      />
    );
  }
  if (cards === undefined) return <RoutePending label="Getting deleted cards" />;
  if (cards.length === 0) return <EmptyState icon={<BinIcon size={24} />} title="Nothing to restore" />;
  return (
    <div className="flex flex-col gap-5">
      <p ref={intro} tabIndex={-1} className="px-1 text-fg-subtle text-sm outline-hidden">
        Anyone who was in the wallet when a card was deleted can restore it, with its history, photos and PIN. Until then, Tally shows nobody its number or PIN.
      </p>
      <DataCard>
        <ul aria-label="Deleted cards" className="flex flex-col divide-y divide-border-subtle">
          {cards.map((card) => (
            <li key={card.id} className="flex items-center gap-3 px-4 py-3 @max-narrow:flex-wrap">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 @max-narrow:basis-full">
                <p className="break-words font-medium">{cardName(card)}</p>
                <BalanceText size="small" cents={card.balanceCents} currency={card.currency} />
                <p className="break-words text-fg-subtle text-sm">
                  Deleted{card.deletedByName !== null && ` by ${card.deletedById === me?.id ? "You" : card.deletedByName}`} ·{" "}
                  <time dateTime={card.deletedAt} title={formatDate(card.deletedAt)}>
                    {formatRelative(card.deletedAt)}
                  </time>
                </p>
                {wallets.length > 1 && <p className="break-words text-fg-subtle text-sm">{wallets.find((wallet) => wallet.id === card.walletId)?.name}</p>}
              </div>
              <Button
                type="button"
                variant="outline"
                intent="neutral"
                size="lg"
                className="h-11 shrink-0"
                aria-label={`Restore ${cardName(card)}`}
                loading={restoring === card.id}
                disabled={restoring !== undefined || signedOut}
                onClick={() => void restore(card)}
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
