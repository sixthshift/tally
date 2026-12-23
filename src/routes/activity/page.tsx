import { useMemo } from "react";
import { useSnapshot } from "../../client/data";
import type { HistoryRow } from "../../client/store/view";
import { HistoryList } from "../../components/card/HistoryList";
import { AppShell } from "../../components/shell/AppShell";
import { EmptyState } from "../../components/shell/EmptyState";
import { LocalGate } from "../../components/shell/LocalGate";
import { DataCard, Section } from "../../components/shell/Section";
import { Totals } from "../../components/shell/Totals";
import { ActivityIcon } from "../../components/ui/icons";
import type { Departure } from "../../domain/sync";
import { daysBetween, formatDate, toDateOnly } from "../../lib/dates";
import { totalsByCurrency } from "../../lib/totals";

/** How far back the list goes. A household's month fits; older lines are on each card's own page. */
const SHOWN = 100;
const MONTH_MS = 30 * 86_400_000;

export function ActivityPage() {
  return (
    <AppShell title="Activity" current="activity" wide>
      <LocalGate>
        <Activity />
      </LocalGate>
    </AppShell>
  );
}

type Day = { date: string; rows: HistoryRow[]; departures: Departure[] };

/** The lines by the day they happened on this phone's calendar, latest first. Pure. */
export function byDay(rows: readonly HistoryRow[], departures: readonly Departure[]): Day[] {
  const days = new Map<string, Day>();
  const on = (moment: string): Day => {
    const date = toDateOnly(new Date(moment));
    const day = days.get(date) ?? { date, rows: [], departures: [] };
    days.set(date, day);
    return day;
  };
  for (const row of rows) on(row.occurredAt).rows.push(row);
  for (const departure of departures) on(departure.at).departures.push(departure);
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** "Today", "Yesterday", or the date. Pure. */
export function dayTitle(date: string, today: string): string {
  const ago = daysBetween(date, today);
  return ago === 0 ? "Today" : ago === 1 ? "Yesterday" : formatDate(date);
}

function Activity() {
  const { cards, entriesFor, departures, me } = useSnapshot();
  const byId = useMemo(() => new Map(cards.map((card) => [card.id, card])), [cards]);
  const rows = useMemo(() => {
    const all: HistoryRow[] = cards.flatMap((card) => entriesFor(card.id)).filter((row) => row.kind !== "void");
    return all.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt)).slice(0, SHOWN);
  }, [cards, entriesFor]);
  const days = useMemo(() => byDay(rows, departures), [rows, departures]);
  const spent = useMemo(() => {
    const since = Date.now() - MONTH_MS;
    const recent = cards.flatMap((card) => entriesFor(card.id)).filter((row) => row.kind === "spend" && !row.voided && Date.parse(row.occurredAt) >= since);
    return totalsByCurrency(
      recent,
      (row) => byId.get(row.cardId)?.currency ?? "AUD",
      (row) => row.amountCents
    );
  }, [cards, entriesFor, byId]);

  if (days.length === 0) {
    return <EmptyState icon={<ActivityIcon size={24} />} title="Nothing yet" body="Spends, top-ups and balance checks on every card you share show up here." />;
  }
  const today = toDateOnly();
  return (
    // The total goes beside the list where there is room.
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start lg:gap-12">
      <div className="empty:hidden lg:sticky lg:top-6 lg:order-last lg:rounded-xl lg:border lg:border-border-subtle lg:bg-bg-normal lg:p-5">
        <Totals title="Spent in the last 30 days" totals={spent} />
      </div>
      <div className="flex flex-col gap-6">
        {days.map((day) => (
          <Section key={day.date} title={dayTitle(day.date, today)}>
            <DataCard className="px-4">
              <HistoryList rows={day.rows} departures={day.departures} meId={me?.id} cardOf={(id) => byId.get(id)} />
            </DataCard>
          </Section>
        ))}
        {rows.length === SHOWN && <p className="text-center text-fg-subtle text-sm">The latest {SHOWN}. Older ones are on each card's page.</p>}
      </div>
    </div>
  );
}
