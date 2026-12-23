import { formatCents } from "../../lib/money";
import type { totalsByCurrency } from "../../lib/totals";
import { Section } from "./Section";

/** A sum over cards, a line per currency. Nothing when there's nothing to add up. */
export function Totals({ title, totals }: { title: string; totals: ReturnType<typeof totalsByCurrency> }) {
  if (totals.length === 0) return null;
  return (
    <Section title={title} className="gap-0 [&_h2]:font-medium [&_h2]:text-fg-subtle [&_h2]:text-sm">
      <ul className="flex flex-col px-1">
        {totals.map((total) => (
          // The amount names its currency itself: "$12.00" is AUD, anything else carries its code ("NZD 12.00").
          <li key={total.currency} className="font-bold text-3xl tabular-nums tracking-tight">
            {formatCents(total.cents, total.currency)}
          </li>
        ))}
      </ul>
    </Section>
  );
}
