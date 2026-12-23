import { useMemo } from "react";
import { useSnapshot } from "../../client/data";
import { CardList } from "../../components/card/CardList";
import { AppShell } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { DataCard, LinkRow, Section } from "../../components/shell/Section";
import { Totals } from "../../components/shell/Totals";
import { ArchiveIcon, BinIcon } from "../../components/ui/icons";
import { isUsable } from "../../domain/card";
import { totalsByCurrency } from "../../lib/totals";

export function ArchivePage() {
  return (
    <AppShell title="Archive" back={{ href: "/" }} current="cards" wide>
      <LocalGate>
        <div className="flex flex-col gap-6">
          <Archive />
          <DataCard>
            <LinkRow href="/archive/deleted" icon={<BinIcon size={20} />} label="Deleted cards" />
          </DataCard>
        </div>
      </LocalGate>
    </AppShell>
  );
}

function Archive() {
  const { cards, wallets } = useSnapshot();
  const archived = useMemo(() => cards.filter((card) => !isUsable(card)), [cards]);
  // What's still on cards nobody's using: an expired card someone forgot, a card archived with money on it.
  const left = useMemo(
    () =>
      totalsByCurrency(
        archived.filter((c) => c.balanceCents > 0),
        (c) => c.currency,
        (c) => c.balanceCents
      ),
    [archived]
  );

  if (archived.length === 0) {
    return (
      <EmptyState
        icon={<ArchiveIcon size={24} />}
        title="Nothing in the archive"
        body="Cards land here when they're used up or expired, or when you archive them."
      />
    );
  }
  return (
    <>
      <Totals title="Still on these cards" totals={left} />
      <Section title="Cards" aside={archived.length === 1 ? "1 card" : `${archived.length} cards`}>
        <CardList cards={archived} wallets={wallets} label="Archived cards" />
        <p className="px-1 text-fg-subtle text-sm">Used up, expired, or put away. Open one to top it up, check its balance or bring it back.</p>
      </Section>
    </>
  );
}
