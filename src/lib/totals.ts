// Totals across cards, per currency (docs/spec.md §3.5): shown only on the
// archive and activity pages, never as a headline, and never adding one
// currency to another (§11). Pure.

/** Sum `amount` of each item by its currency: AUD first, then by currency code, so the order never jumps as amounts change. Zero totals are left out. */
export function totalsByCurrency<T>(
  items: readonly T[],
  currencyOf: (item: T) => string,
  amountOf: (item: T) => number
): { currency: string; cents: number }[] {
  const sums = new Map<string, number>();
  for (const item of items) {
    const cents = amountOf(item);
    if (cents === 0) continue;
    const currency = currencyOf(item);
    sums.set(currency, (sums.get(currency) ?? 0) + cents);
  }
  return [...sums.entries()]
    .map(([currency, cents]) => ({ currency, cents }))
    .filter((t) => t.cents !== 0)
    .sort((a, b) => (a.currency === "AUD" ? -1 : b.currency === "AUD" ? 1 : a.currency.localeCompare(b.currency)));
}
