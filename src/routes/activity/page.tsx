import { useMemo } from "react";
import { useSnapshot } from "../../client/data";
import type { HistoryRow } from "../../client/store/view";
import { HistoryList } from "../../components/card/HistoryList";
import { AppShell } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { DataCard, Section } from "../../components/shell/Section";
import { ActivityIcon } from "../../components/ui/icons";
import { formatCents } from "../../lib/money";
import { totalsByCurrency } from "../../lib/totals";

/** How far back the list goes. A household's month fits; older lines are on each card's own page. */
const SHOWN = 100;
const MONTH_MS = 30 * 86_400_000;

export function ActivityPage() {
  return (
    <AppShell title="Activity" current="activity">
      <LocalGate>
        <Activity />
      </LocalGate>
    </AppShell>
  );
}

function Activity() {
  const { cards, entriesFor, departures, me } = useSnapshot();
  const byId = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const rows = useMemo(() => {
    const all: HistoryRow[] = cards.flatMap((card) => entriesFor(card.id)).filter((row) => row.kind !== "void");
    return all.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).slice(0, SHOWN);
  }, [cards, entriesFor]);
  const spent = useMemo(() => {
    const since = Date.now() - MONTH_MS;
    const recent = cards.flatMap((card) => entriesFor(card.id)).filter((row) => row.kind === "spend" && !row.voided && Date.parse(row.occurredAt) >= since);
    return totalsByCurrency(
      recent,
      (row) => byId.get(row.cardId)?.currency ?? "AUD",
      (row) => row.amountCents
    );
  }, [cards, entriesFor, byId]);

  if (rows.length === 0 && departures.length === 0) {
    return <EmptyState icon={<ActivityIcon size={24} />} title="Nothing yet" body="Spends, top-ups and balance checks on every card you share show up here." />;
  }
  return (
    <div className="flex flex-col gap-5">
      {spent.length > 0 && (
        <Section title="Spent in the last 30 days">
          <ul className="flex flex-col gap-1 px-1">
            {spent.map((total) => (
              // The amount names its currency itself: "$12.00" is AUD, anything else carries its code ("NZD 12.00").
              <li key={total.currency} className="font-mono font-semibold text-lg tabular-nums">
                {formatCents(total.cents, total.currency)}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Recent" aside={rows.length === SHOWN ? `Latest ${SHOWN}` : undefined}>
        <DataCard className="px-4">
          <HistoryList rows={rows} departures={departures} meId={me?.id} cardOf={(id) => byId.get(id)} />
        </DataCard>
      </Section>
    </div>
  );
}
