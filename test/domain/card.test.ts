import { describe, expect, test } from "vitest";
import { cardInputSchema, cardPatchSchema, expiryOf, groupNumber, numberLast4 } from "../../src/domain/card";

const walletId = "6f1c1a52-9a8e-4c1b-8a64-3b0f2d6f4e21";
const minimal = { merchant: "Coles", walletId, balanceCents: 5000 };

describe("cardInputSchema", () => {
  test("only merchant, wallet and balance are required; the rest default", () => {
    expect(cardInputSchema.parse(minimal)).toEqual({
      merchant: "Coles",
      label: null,
      number: null,
      pin: null,
      barcode: "code128",
      currency: "AUD",
      expiresOn: null,
      noExpiry: false,
      balanceUrl: null,
      notes: null,
      walletId,
      balanceCents: 5000,
    });
  });

  test("merchant is trimmed and must be 1–80 characters", () => {
    expect(cardInputSchema.parse({ ...minimal, merchant: "  JB Hi-Fi " }).merchant).toBe("JB Hi-Fi");
    expect(cardInputSchema.safeParse({ ...minimal, merchant: "   " }).success).toBe(false);
    expect(cardInputSchema.safeParse({ ...minimal, merchant: "x".repeat(80) }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, merchant: "x".repeat(81) }).success).toBe(false);
  });

  test("the number has its spaces stripped before the 64-character limit", () => {
    expect(cardInputSchema.parse({ ...minimal, number: " 1234 5678\t9012 3456 " }).number).toBe("1234567890123456");
    expect(cardInputSchema.safeParse({ ...minimal, number: "1".repeat(64) }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, number: `${"1 ".repeat(64)}` }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, number: "1".repeat(65) }).success).toBe(false);
    expect(cardInputSchema.parse({ ...minimal, number: "   " }).number).toBeNull();
  });

  test("the PIN is kept as typed, up to 16 characters; empty means none", () => {
    expect(cardInputSchema.parse({ ...minimal, pin: "0420" }).pin).toBe("0420");
    expect(cardInputSchema.parse({ ...minimal, pin: "" }).pin).toBeNull();
    expect(cardInputSchema.safeParse({ ...minimal, pin: "1".repeat(16) }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, pin: "1".repeat(17) }).success).toBe(false);
  });

  test("barcode is one of the four kinds", () => {
    for (const barcode of ["code128", "qr", "ean13", "none"]) {
      expect(cardInputSchema.parse({ ...minimal, barcode }).barcode).toBe(barcode);
    }
    expect(cardInputSchema.safeParse({ ...minimal, barcode: "pdf417" }).success).toBe(false);
  });

  test("currency is a three-letter code", () => {
    expect(cardInputSchema.parse({ ...minimal, currency: "NZD" }).currency).toBe("NZD");
    expect(cardInputSchema.safeParse({ ...minimal, currency: "aud" }).success).toBe(false);
    expect(cardInputSchema.safeParse({ ...minimal, currency: "$" }).success).toBe(false);
  });

  test("expiresOn is a real YYYY-MM-DD date or null", () => {
    expect(cardInputSchema.parse({ ...minimal, expiresOn: "2027-03-12" }).expiresOn).toBe("2027-03-12");
    expect(cardInputSchema.parse({ ...minimal, expiresOn: "2028-02-29" }).expiresOn).toBe("2028-02-29");
    expect(cardInputSchema.parse({ ...minimal, expiresOn: null }).expiresOn).toBeNull();
    for (const expiresOn of ["2027-02-29", "2027-13-01", "12/03/2027", "2027-3-12", "2027-03-12T00:00:00Z"]) {
      expect(cardInputSchema.safeParse({ ...minimal, expiresOn }).success).toBe(false);
    }
  });

  test("no expiry is said, never assumed, and can't come with a date", () => {
    expect(cardInputSchema.parse({ ...minimal, noExpiry: true })).toMatchObject({ expiresOn: null, noExpiry: true });
    // What an app from before the field sends when nobody touched the old default.
    expect(cardInputSchema.parse({ ...minimal, expiresOn: null }).noExpiry).toBe(false);
    expect(cardInputSchema.safeParse({ ...minimal, expiresOn: "2027-03-12", noExpiry: true }).success).toBe(false);
    expect(cardInputSchema.safeParse({ ...minimal, expiresOn: "2027-03-12", noExpiry: false }).success).toBe(true);
  });

  test("balanceUrl is an http(s) link or null", () => {
    expect(cardInputSchema.parse({ ...minimal, balanceUrl: "https://example.com/balance" }).balanceUrl).toBe("https://example.com/balance");
    expect(cardInputSchema.parse({ ...minimal, balanceUrl: "http://example.com" }).balanceUrl).toBe("http://example.com");
    expect(cardInputSchema.parse({ ...minimal, balanceUrl: "" }).balanceUrl).toBeNull();
    for (const balanceUrl of ["javascript:alert(1)", "ftp://example.com", "example.com", "data:text/html,hi"]) {
      expect(cardInputSchema.safeParse({ ...minimal, balanceUrl }).success).toBe(false);
    }
  });

  test("notes are trimmed, up to 1000 characters", () => {
    expect(cardInputSchema.parse({ ...minimal, notes: " works at all Westfield stores " }).notes).toBe("works at all Westfield stores");
    expect(cardInputSchema.safeParse({ ...minimal, notes: "x".repeat(1000) }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, notes: "x".repeat(1001) }).success).toBe(false);
  });

  test("label is optional, trimmed, up to 80 characters", () => {
    expect(cardInputSchema.parse({ ...minimal, label: " Birthday from Mum " }).label).toBe("Birthday from Mum");
    expect(cardInputSchema.safeParse({ ...minimal, label: "x".repeat(81) }).success).toBe(false);
  });

  test("the opening balance is non-negative integer cents", () => {
    expect(cardInputSchema.safeParse({ ...minimal, balanceCents: 0 }).success).toBe(true);
    expect(cardInputSchema.safeParse({ ...minimal, balanceCents: -1 }).success).toBe(false);
    expect(cardInputSchema.safeParse({ ...minimal, balanceCents: 12.5 }).success).toBe(false);
  });

  test("the wallet id is a UUID", () => {
    expect(cardInputSchema.safeParse({ ...minimal, walletId: "home" }).success).toBe(false);
  });
});

describe("cardPatchSchema", () => {
  test("a field left out stays out: no defaults fill in", () => {
    expect(cardPatchSchema.parse({ merchant: "Myer" })).toEqual({ merchant: "Myer" });
    expect(cardPatchSchema.parse({})).toEqual({});
  });

  test("null or empty clears an optional field", () => {
    expect(cardPatchSchema.parse({ label: "", expiresOn: null, pin: "" })).toEqual({ label: null, expiresOn: null, pin: null });
  });

  test("it can't change the wallet or the balance", () => {
    expect(cardPatchSchema.parse({ walletId, balanceCents: 1 })).toEqual({});
  });

  test("the same rules apply as on create", () => {
    expect(cardPatchSchema.safeParse({ merchant: "" }).success).toBe(false);
    expect(cardPatchSchema.parse({ number: "1234 5678" })).toEqual({ number: "12345678" });
  });
});

test("an edit can't set both a date and no expiry", () => {
  expect(cardPatchSchema.safeParse({ expiresOn: "2027-03-12", noExpiry: true }).success).toBe(false);
  expect(cardPatchSchema.parse({ noExpiry: true })).toEqual({ noExpiry: true });
});

test("expiryOf: a date, a person's word that it never expires, or nobody knows", () => {
  expect(expiryOf({ expiresOn: "2027-03-12", noExpiry: false })).toBe("date");
  expect(expiryOf({ expiresOn: null, noExpiry: true })).toBe("none");
  expect(expiryOf({ expiresOn: null, noExpiry: false })).toBe("unknown");
  // A phone's copy stored before the field existed.
  expect(expiryOf({ expiresOn: null })).toBe("unknown");
});

describe("numberLast4", () => {
  test("the last four characters, ignoring spaces", () => {
    expect(numberLast4("1234567890123456")).toBe("3456");
    expect(numberLast4("1234 5678 9012 34 56")).toBe("3456");
  });

  test("the whole number when it's shorter than four", () => {
    expect(numberLast4("12")).toBe("12");
    expect(numberLast4("")).toBe("");
  });
});

describe("groupNumber", () => {
  test("groups of four", () => {
    expect(groupNumber("1234567890123456")).toBe("1234 5678 9012 3456");
  });

  test("regroups a number typed with odd spacing", () => {
    expect(groupNumber(" 12 345678 90123456 ")).toBe("1234 5678 9012 3456");
  });

  test("a short last group stays short, with no trailing space", () => {
    expect(groupNumber("1234567890")).toBe("1234 5678 90");
    expect(groupNumber("12345678")).toBe("1234 5678");
    expect(groupNumber("123")).toBe("123");
    expect(groupNumber("")).toBe("");
  });

  test("a number with letters or dashes is shown as printed, not cut into fours", () => {
    expect(groupNumber("UBER-GIFT-ABCD-1234")).toBe("UBER-GIFT-ABCD-1234");
  });
});
