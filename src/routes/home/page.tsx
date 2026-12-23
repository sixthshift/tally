import { Button } from "@sixthshift/design-system/button";
import { SearchInput } from "@sixthshift/design-system/search-input";
import { useDeferredValue, useMemo, useState } from "react";
import { useSnapshot, useSyncState } from "../../client/data";
import { CardList } from "../../components/card/CardList";
import { HistoryList } from "../../components/card/HistoryList";
import { AppShell, BAR_ICON_SIZE } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { NoWallet } from "../../components/shell/NoWallet";
import { DataCard, LinkRow, Section } from "../../components/shell/Section";
import { SyncLine } from "../../components/shell/SyncLine";
import { useWide } from "../../components/shell/useWide";
import { AppLink } from "../../components/ui/AppLink";
import { ArchiveIcon, CalendarIcon, ChevronRightIcon, PlusIcon } from "../../components/ui/icons";
import { WRAP_XL } from "../../components/ui/narrow";
import { isUsable } from "../../domain/card";
import type { Departure } from "../../domain/sync";
import { expiringSoon, expiryUnknown, matchesCard } from "./search";

export function HomePage() {
  const { me, cards, wallets, departures } = useSnapshot();
  const sync = useSyncState();
  const wideWindow = useWide();
  // Read only once there's a copy (LocalGate): before that, no wallets means nothing.
  const noWallet = wallets.length === 0;
  const firstRun = cards.length === 0 && departures.length === 0;
  const readOnly = sync.error === "signed-out";
  const canAdd = !(noWallet || firstRun || readOnly || me === undefined);
  return (
    <AppShell
      // The sidebar already says Tally.
      title={wideWindow ? "Cards" : "Tally"}
      current="cards"
      wide
      status={<SyncLine {...sync} />}
      actions={
        readOnly ? (
          <AppLink href="/signin" className="inline-flex min-h-11 items-center px-2 font-semibold text-fg-brand underline-offset-2 hover:underline">
            Sign in
          </AppLink>
        ) : canAdd ? (
          <Button
            asChild
            variant="solid"
            intent="brand"
            size="xl"
            className={`${BAR_ICON_SIZE} rounded-full p-0 lg:h-12 lg:w-auto lg:max-w-none lg:px-5 [&_svg]:size-6`}
          >
            <AppLink href="/cards/new" aria-label="Add card">
              <PlusIcon />
              {wideWindow && "Add card"}
            </AppLink>
          </Button>
        ) : undefined
      }
    >
      <LocalGate>{noWallet ? <NoWallet /> : firstRun ? <FirstRun /> : <CardsHome />}</LocalGate>
    </AppShell>
  );
}

function FirstRun() {
  return (
    <div className="flex flex-col gap-6">
      <EmptyState
        cards
        title="No cards yet"
        body="Add a gift card and it lives on this device, with its balance and barcode ready at the register."
        action={
          <Button asChild variant="solid" intent="brand" size="xl" className={WRAP_XL}>
            <AppLink href="/cards/new">Add your first card</AppLink>
          </Button>
        }
      />
      {/* The way to the deleted cards, when every card is one. */}
      <Elsewhere archived={0} />
    </div>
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
  const rest = useMemo(() => usable.filter((card) => card.status !== "expiring"), [usable]);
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
    <div className="flex flex-col gap-6">
      <SearchInput
        value={query}
        onValueChange={setQuery}
        onClear={() => setQuery("")}
        clearLabel="Clear search"
        aria-label="Search cards"
        placeholder="Search cards"
        enterKeyHint="search"
        autoComplete="off"
        className="h-12 text-base lg:max-w-md [&_input]:rounded-xl [&_input]:border-border-subtle [&_input]:shadow-none"
      />

      {found !== null ? (
        <SearchResults query={deferred} found={found} wallets={wallets} meId={me?.id} />
      ) : (
        <>
          {soon.length > 0 && (
            <Section title="Expiring soon">
              <CardList cards={soon} wallets={wallets} label="Cards expiring soon" />
            </Section>
          )}
          {rest.length > 0 && (
            <Section title={soon.length > 0 ? "Other cards" : "Cards"} aside={count(rest.length)}>
              <CardList cards={rest} wallets={wallets} label="Cards" />
            </Section>
          )}
          {usable.length === 0 && (
            <p className="px-1 py-6 text-center text-fg-subtle">
              {cards.length === 0 ? "No cards here now." : "Every card is used up, expired or archived. They're in the archive."}
            </p>
          )}
        </>
      )}

      {found === null && unknown.length > 0 ? (
        <details className="group flex flex-col gap-3">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl border border-border-subtle bg-bg-normal px-4 py-2.5 transition-colors hover:bg-bg-subtle-hovered focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-focus-ring [&::-webkit-details-marker]:hidden">
            <span className="text-fg-subtle">
              <CalendarIcon size={20} />
            </span>
            <span className="min-w-0 flex-1 break-words font-medium">Expiry not recorded</span>
            <span className="shrink-0 text-fg-subtle text-sm">{count(unknown.length)}</span>
            <span className="shrink-0 text-fg-subtle transition-transform group-open:rotate-90">
              <ChevronRightIcon size={18} />
            </span>
          </summary>
          <div className="mt-3">
            <CardList cards={unknown} wallets={wallets} label="Expiry not recorded" />
          </div>
        </details>
      ) : null}
      <Elsewhere archived={archived} />
    </div>
  );
}

function Elsewhere({ archived }: { archived: number }) {
  return (
    <DataCard className="-mt-3">
      <LinkRow href="/archive" icon={<ArchiveIcon size={20} />} label="Archive" aside={archived === 0 ? "Empty" : count(archived)} />
    </DataCard>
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
          <CardList cards={found.usable} wallets={wallets} label="Search results" />
        </Section>
      )}
      {found.archived.length > 0 && (
        <Section title="In the archive" aside={count(found.archived.length)}>
          <CardList cards={found.archived} wallets={wallets} label="Archived results" />
        </Section>
      )}
      {gone}
    </>
  );
}
