import { useMemo } from "react";
import { useSnapshot } from "../../client/data";
import { CardList } from "../../components/card/CardList";
import { AppShell } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { QUIET_LINE, Section } from "../../components/shell/Section";
import { AppLink } from "../../components/ui/AppLink";
import { ArchiveIcon, BinIcon, ChevronRightIcon } from "../../components/ui/icons";
import { formatCents } from "../../lib/money";
import { totalsByCurrency } from "../../lib/totals";
import { isUsable } from "../home/search";

export function ArchivePage() {
  return (
    <AppShell title="Archive" back={{ href: "/" }} current="cards">
      <LocalGate>
        <div className="flex flex-col gap-5">
          <Archive />
          <AppLink href="/archive/deleted" className={QUIET_LINE}>
            <BinIcon size={20} />
            <span className="flex-1 font-medium">Deleted cards</span>
            <ChevronRightIcon size={18} />
          </AppLink>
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
    <div className="flex flex-col gap-5">
      <p className="px-1 text-fg-subtle text-sm">Used-up, expired and archived cards. Open one to top it up, check its balance or unarchive it.</p>
      {left.length > 0 && (
        <Section title="Still on these cards">
          <ul className="flex flex-col gap-1 px-1">
            {left.map((total) => (
              // The amount names its currency itself: "$12.00" is AUD, anything else carries its code ("NZD 12.00").
              <li key={total.currency} className="font-mono font-semibold text-lg tabular-nums">
                {formatCents(total.cents, total.currency)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Cards" aside={archived.length === 1 ? "1 card" : `${archived.length} cards`}>
        <CardList cards={archived} wallets={wallets} label="Archived cards" />
      </Section>
    </div>
  );
}
