import { describe, expect, test } from "vitest";
import type { CardPatch, CardWithBalance } from "../../src/domain/card";
import { emptyValues, merchantSuggestions, toNewCard, toPatch, valuesOf } from "../../src/routes/cards/components/formRules";

const WALLET = "11111111-1111-4111-8111-111111111111";

const card: CardWithBalance = {
  id: "22222222-2222-4222-8222-222222222222",
  walletId: WALLET,
  merchant: "Myer",
  label: null,
  number: "6280001234567890",
  hasPin: true,
  barcode: "code128",
  currency: "AUD",
  expiresOn: null,
  noExpiry: false,
  balanceUrl: null,
  notes: null,
  archivedAt: null,
  photos: [],
  createdAt: "2026-10-01T00:00:00Z",
  updatedAt: "2026-10-01T00:00:00Z",
  balanceCents: 5000,
  status: "active",
  daysToExpiry: null,
};

describe("toNewCard", () => {
  test("merchant, balance and an answer about expiry are enough; the balance is cents and the number loses its spaces", () => {
    const result = toNewCard({ ...emptyValues(WALLET), expiry: "unknown", merchant: "  Myer ", balance: "37.6", number: "6280 0012 3456" });
    expect(result).toEqual({
      ok: true,
      input: {
        merchant: "Myer",
        label: null,
        number: "628000123456",
        barcode: "code128",
        expiresOn: null,
        noExpiry: false,
        balanceUrl: null,
        notes: null,
        pin: null,
        walletId: WALLET,
        balanceCents: 3760,
        currency: "AUD",
      },
    });
  });

  test("says what's wrong beside each field", () => {
    const result = toNewCard({ ...emptyValues(WALLET), balance: "12.345", expiry: "date", balanceUrl: "myer.com" });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(["balance", "balanceUrl", "expiresOn", "merchant"]);
  });

  test("a $0 card is allowed: it goes straight to the archive", () => {
    expect(toNewCard({ ...emptyValues(WALLET), merchant: "Kmart", balance: "0", expiry: "none" })).toMatchObject({ ok: true, input: { balanceCents: 0 } });
  });

  test("a new card starts with no answer about expiry, and isn't saved without one", () => {
    const values = { ...emptyValues(WALLET), merchant: "Kmart", balance: "5" };
    expect(toNewCard(values)).toEqual({ ok: false, errors: { expiry: expect.any(String) } });
  });

  test("each answer sends itself, and a date only when it has one", () => {
    const values = { ...emptyValues(WALLET), merchant: "Kmart", balance: "5", expiresOn: "2027-03-12" };
    expect(toNewCard({ ...values, expiry: "date" })).toMatchObject({ ok: true, input: { expiresOn: "2027-03-12", noExpiry: false } });
    expect(toNewCard({ ...values, expiry: "none" })).toMatchObject({ ok: true, input: { expiresOn: null, noExpiry: true } });
    expect(toNewCard({ ...values, expiry: "unknown" })).toMatchObject({ ok: true, input: { expiresOn: null, noExpiry: false } });
    expect(toNewCard({ ...values, expiry: "date", expiresOn: "" })).toEqual({ ok: false, errors: { expiresOn: expect.any(String) } });
  });
});

describe("toPatch", () => {
  test("nothing changed sends nothing, and an empty PIN keeps the PIN", () => {
    expect(toPatch(valuesOf(card), card)).toEqual({ ok: true, patch: {} });
  });

  test("only the changed fields are sent", () => {
    expect(toPatch({ ...valuesOf(card), label: "From Mum", number: "6280 0012 3456 7891" }, card)).toEqual({
      ok: true,
      patch: { label: "From Mum", number: "6280001234567891" },
    });
  });

  test("a new PIN replaces it; Remove the PIN clears it", () => {
    expect(toPatch({ ...valuesOf(card), pin: "9999" }, card)).toEqual({ ok: true, patch: { pin: "9999" } });
    expect(toPatch({ ...valuesOf(card), pin: "9999", removePin: true }, card)).toEqual({ ok: true, patch: { pin: null } });
  });

  test("editing starts from what is stored, and can change between all three", () => {
    const dated = { ...card, expiresOn: "2027-03-12" };
    const never = { ...card, noExpiry: true };
    expect([card, dated, never].map((c) => valuesOf(c).expiry)).toEqual(["unknown", "date", "none"]);
    for (const c of [card, dated, never]) expect(toPatch(valuesOf(c), c)).toEqual({ ok: true, patch: {} });
    const patchOf = (from: CardWithBalance, change: object) => toPatch({ ...valuesOf(from), ...change }, from);
    expect(patchOf(card, { expiry: "none" })).toEqual({ ok: true, patch: { expiresOn: null, noExpiry: true } });
    expect(patchOf(never, { expiry: "unknown" })).toEqual({ ok: true, patch: { expiresOn: null, noExpiry: false } });
    expect(patchOf(dated, { expiry: "unknown" })).toEqual({ ok: true, patch: { expiresOn: null, noExpiry: false } });
    expect(patchOf(never, { expiry: "date", expiresOn: "2027-05-01" })).toEqual({ ok: true, patch: { expiresOn: "2027-05-01", noExpiry: false } });
    expect(patchOf(dated, { expiresOn: "2027-05-01" })).toEqual({ ok: true, patch: { expiresOn: "2027-05-01", noExpiry: false } });
  });

  describe("after a save that failed once sent", () => {
    const back = valuesOf(card);
    const retry = (values: typeof back, sent: CardPatch[], latest = {}) => toPatch(values, card, { sent, latest: { ...card, ...latest } });

    test("a field put back is sent again if the save arrived, or if nobody can tell; one never sent isn't", () => {
      expect(retry(back, [{ label: "New" }], { label: "New" })).toEqual({ ok: true, patch: { label: null } });
      expect(retry(back, [{ label: "New" }])).toEqual({ ok: true, patch: { label: null } });
      expect(retry({ ...back, notes: "Food court" }, [{ label: "New" }])).toEqual({ ok: true, patch: { label: null, notes: "Food court" } });
      // The first of two failed saves may be the one that arrived.
      expect(retry(back, [{ label: "New" }, { label: "Newer" }], { label: "New" })).toEqual({ ok: true, patch: { label: null } });
    });

    test("a field put back is left alone if someone else has set it since", () => {
      expect(retry(back, [{ label: "New" }], { label: "Theirs" })).toEqual({ ok: true, patch: {} });
      // Typing something of your own over it still sends it.
      expect(retry({ ...back, label: "New" }, [{ label: "New" }], { label: "Theirs" })).toEqual({ ok: true, patch: { label: "New" } });
    });

    test("expiry is one answer in two fields", () => {
      const sent = [{ expiresOn: null, noExpiry: true }];
      expect(retry(back, sent, { noExpiry: true })).toEqual({ ok: true, patch: { expiresOn: null, noExpiry: false } });
      expect(retry(back, sent, { expiresOn: "2027-05-01" })).toEqual({ ok: true, patch: {} });
    });

    test("an emptied PIN field can't put the old PIN back, and must not remove it", () => {
      expect(retry(back, [{ pin: "1234" }])).toEqual({ ok: true, patch: {} });
    });
  });

  test("the balance is never part of an edit", () => {
    expect(toPatch({ ...valuesOf(card), balance: "1" }, card)).toEqual({ ok: true, patch: {} });
  });
});

test("merchant suggestions: each name once, whatever its case, in order", () => {
  expect(merchantSuggestions([{ merchant: "myer" }, { merchant: "Coles" }, { merchant: "Myer" }])).toEqual(["Coles", "myer"]);
});
