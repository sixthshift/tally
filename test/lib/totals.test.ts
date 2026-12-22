import { expect, test } from "vitest";
import { totalsByCurrency } from "../../src/lib/totals";

test("totals are per currency, never mixed, AUD first then by code, zeros left out", () => {
  const items = [
    { c: "USD", n: 100 },
    { c: "AUD", n: 1000 },
    { c: "NZD", n: 5000 },
    { c: "AUD", n: 250 },
    { c: "GBP", n: 0 },
  ];
  expect(
    totalsByCurrency(
      items,
      (i) => i.c,
      (i) => i.n
    )
  ).toEqual([
    { currency: "AUD", cents: 1250 },
    { currency: "NZD", cents: 5000 },
    { currency: "USD", cents: 100 },
  ]);
});
