import { expect, test } from "vitest";
import { isUsable } from "../../src/domain/card";
import { expiringSoon, expiryUnknown, matchesCard } from "../../src/routes/home/search";

const card = { merchant: "Café Sydney", label: "Birthday from Mum", number: "6280001234567890" };

test("search matches merchant and label, any case, accents folded, every word", () => {
  expect(matchesCard(card, "cafe")).toBe(true);
  expect(matchesCard(card, "SYD mum")).toBe(true);
  expect(matchesCard(card, "cafe dad")).toBe(false);
  expect(matchesCard(card, "  ")).toBe(true);
});

test("three or more digits match the card number, so 'the one ending 7890' is found", () => {
  expect(matchesCard(card, "7890")).toBe(true);
  expect(matchesCard(card, "78")).toBe(false);
  expect(matchesCard({ ...card, number: null }, "7890")).toBe(false);
});

test("usable cards are active or expiring; the rest belong to the archive", () => {
  expect(["active", "expiring", "expired", "empty", "archived"].map((status) => isUsable({ status: status as never }))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

test("the not-recorded line takes usable cards nobody has answered for", () => {
  const make = (merchant: string, status: string, expiresOn: string | null, noExpiry: boolean) => ({ merchant, status, expiresOn, noExpiry }) as never;
  const cards = [
    make("Unknown", "active", null, false),
    make("Never", "active", null, true),
    make("Dated", "active", "2028-01-01", false),
    make("Soon", "expiring", "2027-01-01", false),
    make("Used up", "empty", null, false),
    make("Archived", "archived", null, false),
  ];
  expect(expiryUnknown(cards).map((c: { merchant: string }) => c.merchant)).toEqual(["Unknown"]);
});

test("Expiring soon is soonest first", () => {
  const make = (merchant: string, daysToExpiry: number) => ({ merchant, daysToExpiry, status: "expiring" }) as never;
  expect(expiringSoon([make("B", 12), make("A", 0), make("C", 12)]).map((c: { merchant: string }) => c.merchant)).toEqual(["A", "B", "C"]);
});
