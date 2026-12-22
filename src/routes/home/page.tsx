import { Button } from "@sixthshift/design-system/button";
import { SearchInput } from "@sixthshift/design-system/search-input";
import { useDeferredValue, useMemo, useState } from "react";
import { useSnapshot, useSyncState } from "../../client/data";
import { CardList } from "../../components/card/CardList";
import { HistoryList } from "../../components/card/HistoryList";
import { AppShell, FloatingActionButton } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { NoWallet } from "../../components/shell/NoWallet";
import { DataCard, QUIET_LINE, Section } from "../../components/shell/Section";
import { SyncLine } from "../../components/shell/SyncLine";
import { AppLink } from "../../components/ui/AppLink";
import { ArchiveIcon, CalendarIcon, ChevronRightIcon, GiftIcon } from "../../components/ui/icons";
import { WRAP_XL } from "../../components/ui/narrow";
import type { Departure } from "../../domain/sync";
import { expiringSoon, expiryUnknown, isUsable, matchesCard } from "./search";

export function HomePage() {
  const { me, cards, wallets, departures } = useSnapshot();
  const sync = useSyncState();
  // Read only once there's a copy (LocalGate): before that, no wallets means nothing.
  const noWallet = wallets.length === 0;
  const firstRun = cards.length === 0 && departures.length === 0;
  const readOnly = sync.error === "signed-out";
  return (
    <AppShell
      title="Tally"
      current="cards"
      fab={noWallet || firstRun || readOnly || me === undefined ? undefined : <FloatingActionButton href="/cards/new" label="Add card" />}
    >
      <div className="flex flex-col gap-5">
        <div className="flex min-h-6 items-center justify-between gap-3 px-1">
          <SyncLine {...sync} />
          {readOnly && (
            <AppLink href="/signin" className="-my-3 inline-flex min-h-11 items-center font-medium text-fg-brand text-sm underline-offset-2 hover:underline">
              Sign in
            </AppLink>
          )}
        </div>
        <LocalGate>{noWallet ? <NoWallet /> : firstRun ? <FirstRun /> : <CardsHome />}</LocalGate>
      </div>
    </AppShell>
  );
}

function FirstRun() {
  return (
    <>
      <EmptyState
        icon={<GiftIcon size={26} />}
        title="No cards yet"
        body="Add a gift card and Tally keeps its balance, number and expiry on this phone, ready at the register."
        action={
          <Button asChild variant="solid" intent="brand" size="xl" className={WRAP_XL}>
            <AppLink href="/cards/new">Add your first card</AppLink>
          </Button>
        }
      />
      {/* The way to the deleted cards, when every card is one. */}
      <ArchiveLink archived={0} />
    </>
  );
}

function CardsHome() {
  const { me, cards, wallets, departures } = useSnapshot();
  const [query, setQuery] = useState("");
  // Typing stays instant with hundreds of cards: the list catches up a frame later.
  const deferred = useDeferredValue(query.trim());

  const usable = useMemo(() => cards.filter(isUsable), [cards]);
  const archived = cards.length - usable.length;
  const soon = useMemo(() => expiringSoon(usable), [usable]);
  const unknown = useMemo(() => expiryUnknown(usable), [usable]);
  const found = useMemo(
    () =>
      deferred === ""
        ? null
        : {
            usable: usable.filter((c) => matchesCard(c, deferred)),
            archived: cards.filter((c) => !isUsable(c) && matchesCard(c, deferred)),
            gone: departures.filter(({ name }) => matchesCard({ merchant: name, label: null, number: null }, deferred)),
          },
    [deferred, usable, cards, departures]
  );

  return (
    <>
      <SearchInput
        value={query}
        onValueChange={setQuery}
        onClear={() => setQuery("")}
        clearLabel="Clear search"
        aria-label="Search cards"
        placeholder="Search cards"
        enterKeyHint="search"
        autoComplete="off"
        className="h-11 text-base"
      />

      {found !== null ? (
        <SearchResults query={deferred} found={found} wallets={wallets} meId={me?.id} />
      ) : (
        <>
          {soon.length > 0 && (
            <Section title="Expiring soon">
              <CardList cards={soon} wallets={wallets} label="Cards expiring soon" clearFab />
            </Section>
          )}
          <Section title="Cards" aside={usable.length > 0 ? count(usable.length) : undefined}>
            {usable.length > 0 ? (
              <CardList cards={usable} wallets={wallets} label="Cards" clearFab />
            ) : (
              <p className="px-1 py-2 text-fg-subtle">
                {cards.length === 0 ? "No cards here now." : "Every card is used up, expired or archived. They're in the archive."}
              </p>
            )}
          </Section>
          {unknown.length > 0 && (
            <details className="group">
              <summary className={`${QUIET_LINE} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
                <CalendarIcon size={20} />
                <span className="flex-1 font-medium">Expiry not recorded</span>
                <span className="text-sm">{count(unknown.length)}</span>
                <span className="transition-transform group-open:rotate-90">
                  <ChevronRightIcon size={18} />
                </span>
              </summary>
              <div className="mt-2">
                <CardList cards={unknown} wallets={wallets} label="Expiry not recorded" clearFab />
              </div>
            </details>
          )}
        </>
      )}

      <ArchiveLink archived={archived} />
    </>
  );
}

function ArchiveLink({ archived }: { archived: number }) {
  return (
    <AppLink href="/archive" className={QUIET_LINE}>
      <ArchiveIcon size={20} />
      <span className="flex-1 font-medium">Archive</span>
      <span className="text-sm">{archived === 0 ? "Empty" : count(archived)}</span>
      <ChevronRightIcon size={18} />
    </AppLink>
  );
}

function count(n: number): string {
  return n === 1 ? "1 card" : `${n} cards`;
}

type CardListProps = Parameters<typeof CardList>[0];

function SearchResults({
  query,
  found,
  wallets,
  meId,
}: {
  query: string;
  found: { usable: CardListProps["cards"]; archived: CardListProps["cards"]; gone: Departure[] };
  wallets: CardListProps["wallets"];
  meId: string | undefined;
}) {
  // Where a card this search names has gone, for someone looking for it at a till.
  const gone = found.gone.length > 0 && (
    <DataCard className="px-4">
      <HistoryList rows={[]} departures={found.gone} meId={meId} />
    </DataCard>
  );
  if (found.usable.length === 0 && found.archived.length === 0) {
    return (
      <div role="status" className="flex flex-col">
        <p className="px-1 py-6 text-center text-fg-subtle">No cards match “{query}”.</p>
        {gone}
      </div>
    );
  }
  return (
    <>
      {found.usable.length > 0 && (
        <Section title="Results" aside={count(found.usable.length)}>
          <CardList cards={found.usable} wallets={wallets} label="Search results" clearFab />
        </Section>
      )}
      {found.archived.length > 0 && (
        <Section title="In the archive" aside={count(found.archived.length)}>
          <CardList cards={found.archived} wallets={wallets} label="Archived results" clearFab />
        </Section>
      )}
      {gone}
    </>
  );
}
