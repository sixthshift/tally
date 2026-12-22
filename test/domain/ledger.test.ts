import { describe, expect, test } from "vitest";
import { balanceOf, cardStatus, daysToExpiry, type Entry, type EntryKind, history, validateEntry } from "../../src/domain/ledger";

const CARD = "card-1";
let seq = 0;

/** An entry at minute `minute` past 09:00 on 1 Mar 2027. */
function entry(kind: EntryKind, amountCents: number, minute: number, extra: Partial<Entry> = {}): Entry {
  seq += 1;
  return {
    id: `e${String(seq).padStart(4, "0")}`,
    cardId: CARD,
    kind,
    amountCents,
    refEntryId: null,
    note: null,
    occurredAt: at(minute),
    createdBy: "user-1",
    ...extra,
  };
}

function at(minute: number): string {
  return new Date(Date.UTC(2027, 2, 1, 9, minute)).toISOString();
}

const check = (cents: number, minute: number, extra?: Partial<Entry>) => entry("check", cents, minute, extra);
const spend = (cents: number, minute: number, extra?: Partial<Entry>) => entry("spend", cents, minute, extra);
const topup = (cents: number, minute: number, extra?: Partial<Entry>) => entry("topup", cents, minute, extra);
const voidOf = (target: Entry, minute: number, extra?: Partial<Entry>) => entry("void", 0, minute, { refEntryId: target.id, ...extra });

describe("balanceOf", () => {
  test("no entries is 0", () => {
    expect(balanceOf([])).toBe(0);
  });

  test("a card with no check is 0, whatever its spends and top-ups", () => {
    expect(balanceOf([topup(1000, 1), spend(300, 2)])).toBe(0);
  });

  test("the first check is the starting balance", () => {
    expect(balanceOf([check(5000, 0)])).toBe(5000);
  });

  test("a check of 0 is a balance of 0", () => {
    expect(balanceOf([check(0, 0)])).toBe(0);
  });

  test("spends subtract and top-ups add after the check", () => {
    expect(balanceOf([check(5000, 0), spend(1240, 1), topup(2000, 2), spend(60, 3)])).toBe(5700);
  });

  test("the latest check wins and resets the balance", () => {
    expect(balanceOf([check(5000, 0), spend(1000, 1), check(3500, 2)])).toBe(3500);
  });

  test("entries before the latest check are ignored", () => {
    expect(balanceOf([spend(999, 0), topup(5, 1), check(2000, 2), spend(500, 3)])).toBe(1500);
    expect(balanceOf([check(5000, 0), spend(4000, 1), topup(100, 2), check(2000, 3), spend(500, 4)])).toBe(1500);
  });

  test("a spend after the latest check but logged before it in the array still counts", () => {
    const first = check(5000, 0);
    const late = spend(700, 5);
    const second = check(4000, 4);
    expect(balanceOf([late, second, first])).toBe(3300);
  });

  test("order comes from occurredAt, not the array order", () => {
    const entries = [check(5000, 0), spend(1000, 1), check(2000, 2), topup(300, 3), spend(100, 4)];
    const expected = balanceOf(entries);
    expect(expected).toBe(2200);
    expect(balanceOf([...entries].reverse())).toBe(expected);
    expect(balanceOf([entries[3]!, entries[0]!, entries[4]!, entries[2]!, entries[1]!])).toBe(expected);
  });

  test("timestamps compare as instants, not as text", () => {
    const a = check(1000, 0, { id: "b", occurredAt: "2027-03-01T09:00:00Z" });
    const b = check(2000, 0, { id: "a", occurredAt: "2027-03-01T09:00:00.000Z" });
    // Same instant, so the tie goes to id: "b" is later.
    expect(balanceOf([a, b])).toBe(1000);
    const offset = spend(100, 0, { occurredAt: "2027-03-01T20:30:00+10:00" }); // 10:30Z
    expect(balanceOf([check(1000, 0, { occurredAt: "2027-03-01T10:00:00Z" }), offset])).toBe(900);
  });

  describe("ties on occurredAt are broken by id", () => {
    test("between two checks, the larger id is the latest", () => {
      const low = check(1000, 5, { id: "aaa" });
      const high = check(2000, 5, { id: "bbb" });
      expect(balanceOf([high, low])).toBe(2000);
      expect(balanceOf([low, high])).toBe(2000);
    });

    test("a spend with the check's time counts only if its id sorts after the check's", () => {
      const theCheck = check(1000, 5, { id: "m" });
      expect(balanceOf([theCheck, spend(100, 5, { id: "z" })])).toBe(900);
      expect(balanceOf([theCheck, spend(100, 5, { id: "a" })])).toBe(1000);
    });

    test("a top-up with the check's time counts only if its id sorts after the check's", () => {
      const theCheck = check(1000, 5, { id: "m" });
      expect(balanceOf([topup(100, 5, { id: "z" }), theCheck])).toBe(1100);
      expect(balanceOf([topup(100, 5, { id: "a" }), theCheck])).toBe(1000);
    });
  });

  describe("voids", () => {
    test("a voided spend doesn't count (undo)", () => {
      const s = spend(1240, 1);
      expect(balanceOf([check(5000, 0), s, voidOf(s, 2)])).toBe(5000);
    });

    test("a voided top-up doesn't count", () => {
      const t = topup(2000, 1);
      expect(balanceOf([check(5000, 0), t, voidOf(t, 2)])).toBe(5000);
    });

    test("a voided check falls back to the previous check", () => {
      const first = check(5000, 0);
      const s = spend(1000, 1);
      const second = check(9999, 2);
      const t = topup(500, 3);
      // With the second check voided, the first check and everything after it count.
      expect(balanceOf([first, s, second, t, voidOf(second, 4)])).toBe(4500);
    });

    test("voiding the only check leaves no check, so the balance is 0", () => {
      const only = check(5000, 0);
      expect(balanceOf([only, spend(100, 1), voidOf(only, 2)])).toBe(0);
    });

    test("a void counts wherever it falls in time, even before its target", () => {
      const s = spend(1000, 10);
      expect(balanceOf([check(5000, 0), s, voidOf(s, 5)])).toBe(5000);
    });

    test("a void of a void has no effect: the first void still stands", () => {
      const s = spend(1000, 1);
      const undo = voidOf(s, 2);
      expect(balanceOf([check(5000, 0), s, undo, voidOf(undo, 3)])).toBe(5000);
    });

    test("a void naming an unknown id changes nothing", () => {
      expect(balanceOf([check(5000, 0), spend(100, 1), entry("void", 0, 2, { refEntryId: "nope" })])).toBe(4900);
    });

    test("voiding the same entry twice is the same as once", () => {
      const s = spend(1000, 1);
      expect(balanceOf([check(5000, 0), s, voidOf(s, 2), voidOf(s, 3)])).toBe(5000);
    });

    test("a void is not a spend: its own amount is never subtracted", () => {
      expect(balanceOf([check(5000, 0), entry("void", 0, 1, { refEntryId: "nope" })])).toBe(5000);
    });
  });

  describe("negative balances are never clamped", () => {
    test("two phones spending offline can take it below 0", () => {
      expect(balanceOf([check(1000, 0), spend(800, 1), spend(800, 1)])).toBe(-600);
    });

    test("a top-up brings it back", () => {
      expect(balanceOf([check(1000, 0), spend(1500, 1), topup(1000, 2)])).toBe(500);
    });
  });
});

describe("history", () => {
  test("is newest first, with the running balance after each entry", () => {
    const c = check(5000, 0);
    const s = spend(1240, 1);
    const t = topup(1000, 2);
    const rows = history([t, c, s]);
    expect(rows.map((row) => row.id)).toEqual([t.id, s.id, c.id]);
    expect(rows.map((row) => row.balanceAfterCents)).toEqual([4760, 3760, 5000]);
    expect(rows.every((row) => !row.voided)).toBe(true);
  });

  test("marks voided entries, and they don't move the running balance", () => {
    const c = check(5000, 0);
    const s = spend(1240, 1);
    const undo = voidOf(s, 2);
    const rows = history([c, s, undo]);
    expect(rows.map((row) => [row.id, row.voided, row.balanceAfterCents])).toEqual([
      [undo.id, false, 5000],
      [s.id, true, 5000],
      [c.id, false, 5000],
    ]);
  });

  test("a voided check falls back in the running balance too", () => {
    const first = check(5000, 0);
    const s = spend(1000, 1);
    const second = check(9999, 2);
    const undo = voidOf(second, 3);
    const rows = history([first, s, second, undo]);
    expect(rows.map((row) => row.balanceAfterCents)).toEqual([4000, 4000, 4000, 5000]);
    expect(rows.find((row) => row.id === second.id)!.voided).toBe(true);
  });

  test("before any check the running balance is 0", () => {
    const rows = history([topup(500, 0), spend(100, 1), check(2000, 2)]);
    expect(rows.map((row) => row.balanceAfterCents)).toEqual([2000, 0, 0]);
  });

  test("the void of a void is not marked voided by it", () => {
    const s = spend(1000, 1);
    const undo = voidOf(s, 2);
    const rows = history([check(5000, 0), s, undo, voidOf(undo, 3)]);
    expect(rows.find((row) => row.id === undo.id)!.voided).toBe(false);
    expect(rows.find((row) => row.id === s.id)!.voided).toBe(true);
  });

  test("keeps every field of the entry", () => {
    const s = spend(100, 1, { note: "coffee", createdBy: "user-2" });
    const [row] = history([s]);
    expect(row).toMatchObject(s);
  });

  test("ties are ordered by id, newest (largest id) first", () => {
    const rows = history([spend(1, 5, { id: "a" }), check(100, 5, { id: "b" }), spend(1, 5, { id: "c" })]);
    expect(rows.map((row) => row.id)).toEqual(["c", "b", "a"]);
    expect(rows.map((row) => row.balanceAfterCents)).toEqual([99, 100, 0]);
  });

  test("the newest row's balance always equals balanceOf", () => {
    const entries = [check(5000, 0), spend(1000, 1), check(2000, 2), topup(300, 3), spend(2500, 4)];
    expect(history(entries)[0]!.balanceAfterCents).toBe(balanceOf(entries));
    expect(history([])).toEqual([]);
  });
});

describe("what a check found (spec §5)", () => {
  /** Each check's gap, oldest first. */
  const gaps = (...entries: Entry[]) =>
    history(entries)
      .filter((row) => row.kind === "check")
      .map((row) => row.gapCents)
      .reverse();

  test("less, more, and just what was expected", () => {
    const expecting3760 = () => [check(5000, 0), spend(1240, 1)];
    expect(gaps(...expecting3760(), check(2500, 2))).toEqual([null, -1260]);
    expect(gaps(...expecting3760(), check(5760, 2))).toEqual([null, 2000]);
    expect(gaps(...expecting3760(), check(3760, 2))).toEqual([null, 0]);
    // From a used-up card, and from below zero.
    expect(gaps(check(0, 0), check(500, 1))).toEqual([null, 500]);
    expect(gaps(check(1000, 0), spend(1500, 1), check(0, 2))).toEqual([null, 500]);
  });

  test("only a check has a gap", () => {
    const s = spend(1240, 1);
    expect(history([check(5000, 0), s, topup(100, 2), voidOf(s, 3)]).map((row) => row.gapCents)).toEqual([null, null, null, null]);
  });

  test("a spend that arrives late, dated before the check, changes the gap and not the balance", () => {
    const known = [check(5000, 0), spend(1240, 1), check(2500, 5)];
    const some = [...known, spend(1000, 3)];
    expect(gaps(...some)).toEqual([null, -260]);
    expect(balanceOf(some)).toBe(2500);
    const all = [...known, spend(1260, 3)];
    expect(gaps(...all)).toEqual([null, 0]);
    expect(balanceOf(all)).toBe(2500);
    // One dated after the check says nothing about it.
    expect(gaps(...known, spend(1260, 6))).toEqual([null, -1260]);
  });

  test("a check that arrives late, between two others, is what the later one is compared with", () => {
    expect(gaps(check(5000, 0), check(2500, 5), check(3000, 3))).toEqual([null, -2000, -500]);
  });

  test("undoing an earlier spend or check changes a later check's gap", () => {
    const first = check(5000, 0);
    const s = spend(1240, 1);
    const last = check(2500, 5);
    expect(gaps(first, s, last, voidOf(s, 6))).toEqual([null, -2500]);
    const middle = check(3000, 3);
    expect(gaps(first, s, middle, last)).toEqual([null, -760, -500]);
    expect(gaps(first, s, middle, last, voidOf(middle, 6))).toEqual([null, null, -1260]);
  });

  test("an undone check has no gap, and with nothing left to compare with neither has the next", () => {
    const first = check(5000, 0);
    const last = check(2500, 5);
    expect(gaps(first, last, voidOf(last, 6))).toEqual([null, null]);
    expect(gaps(first, last, voidOf(first, 6))).toEqual([null, null]);
  });

  test("only a card's first check is its starting balance, undone or not", () => {
    const first = check(5000, 0);
    const later = check(2500, 5);
    const starting = (...entries: Entry[]) =>
      history(entries)
        .filter((row) => row.starting)
        .map((row) => row.id);
    expect(starting(later, spend(1, 1), first)).toEqual([first.id]);
    expect(starting(later, first, voidOf(first, 6))).toEqual([first.id]);
  });
});

describe("validateEntry", () => {
  const ok = { ok: true };
  const fail = (reason: string) => ({ ok: false, reason });

  describe("spend and top-up", () => {
    for (const kind of ["spend", "topup"] as const) {
      test(`${kind}: positive integer cents are accepted`, () => {
        expect(validateEntry(entry(kind, 1, 0), [])).toEqual(ok);
        expect(validateEntry(entry(kind, 123_456, 0), [])).toEqual(ok);
      });

      test(`${kind}: 0 and negative are refused`, () => {
        expect(validateEntry(entry(kind, 0, 0), [])).toEqual(fail("amount_not_positive"));
        expect(validateEntry(entry(kind, -100, 0), [])).toEqual(fail("amount_not_positive"));
      });

      test(`${kind}: fractions, NaN, infinities and unsafe integers are refused`, () => {
        for (const amount of [12.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
          expect(validateEntry(entry(kind, amount, 0), [])).toEqual(fail("amount_not_integer"));
        }
      });

      test(`${kind}: a refEntryId is refused`, () => {
        expect(validateEntry(entry(kind, 100, 0, { refEntryId: "x" }), [])).toEqual(fail("unexpected_ref"));
      });
    }
  });

  describe("check", () => {
    test("0 and positive are accepted", () => {
      expect(validateEntry(check(0, 0), [])).toEqual(ok);
      expect(validateEntry(check(5000, 0), [])).toEqual(ok);
    });

    test("negative is refused", () => {
      expect(validateEntry(check(-1, 0), [])).toEqual(fail("amount_negative"));
    });

    test("a fraction is refused", () => {
      expect(validateEntry(check(0.5, 0), [])).toEqual(fail("amount_not_integer"));
    });

    test("a refEntryId is refused", () => {
      expect(validateEntry(check(100, 0, { refEntryId: "x" }), [])).toEqual(fail("unexpected_ref"));
    });
  });

  describe("void", () => {
    test("voiding an existing spend, top-up or check on the same card is accepted", () => {
      for (const target of [spend(100, 0), topup(100, 0), check(100, 0)]) {
        expect(validateEntry(voidOf(target, 1), [target])).toEqual(ok);
      }
    });

    test("a void from another member is accepted", () => {
      const s = spend(100, 0, { createdBy: "user-1" });
      expect(validateEntry(voidOf(s, 1, { createdBy: "user-2" }), [s])).toEqual(ok);
    });

    test("the amount must be 0", () => {
      const s = spend(100, 0);
      expect(validateEntry(voidOf(s, 1, { amountCents: 100 }), [s])).toEqual(fail("void_amount_not_zero"));
      expect(validateEntry(voidOf(s, 1, { amountCents: -100 }), [s])).toEqual(fail("void_amount_not_zero"));
    });

    test("it must name an entry", () => {
      expect(validateEntry(entry("void", 0, 1), [])).toEqual(fail("void_missing_ref"));
    });

    test("an unknown target is refused", () => {
      expect(validateEntry(entry("void", 0, 1, { refEntryId: "nope" }), [spend(100, 0)])).toEqual(fail("void_target_not_found"));
    });

    test("a target on another card is refused with the same code as an unknown one", () => {
      const elsewhere = spend(100, 0, { cardId: "card-2" });
      expect(validateEntry(voidOf(elsewhere, 1), [elsewhere])).toEqual(fail("void_target_not_found"));
    });

    test("a void of a void is refused", () => {
      const s = spend(100, 0);
      const undo = voidOf(s, 1);
      expect(validateEntry(voidOf(undo, 2), [s, undo])).toEqual(fail("void_of_void"));
    });

    test("voiding an already voided entry is refused", () => {
      const s = spend(100, 0);
      const undo = voidOf(s, 1);
      expect(validateEntry(voidOf(s, 2), [s, undo])).toEqual(fail("void_target_already_voided"));
    });

    test("a fractional amount is refused as not an integer", () => {
      const s = spend(100, 0);
      expect(validateEntry(voidOf(s, 1, { amountCents: 0.1 }), [s])).toEqual(fail("amount_not_integer"));
    });
  });

  test("occurredAt must be an ISO-8601 timestamp", () => {
    for (const occurredAt of ["", "yesterday", "2027-03-01", "2027-13-45T99:99:99Z", "1 Mar 2027 09:00"]) {
      expect(validateEntry(spend(100, 0, { occurredAt }), [])).toEqual(fail("bad_occurred_at"));
    }
    for (const occurredAt of ["2027-03-01T09:00Z", "2027-03-01T09:00:00Z", "2027-03-01T09:00:00.123Z", "2027-03-01T19:00:00+10:00"]) {
      expect(validateEntry(spend(100, 0, { occurredAt }), [])).toEqual(ok);
    }
  });
});

describe("daysToExpiry", () => {
  test("null with no expiry", () => {
    expect(daysToExpiry(null, "2027-03-01")).toBeNull();
  });

  test("0 on the day, positive before, negative after", () => {
    expect(daysToExpiry("2027-03-01", "2027-03-01")).toBe(0);
    expect(daysToExpiry("2027-03-13", "2027-03-01")).toBe(12);
    expect(daysToExpiry("2027-02-28", "2027-03-01")).toBe(-1);
  });

  test("counts calendar days across months, years and leap days", () => {
    expect(daysToExpiry("2028-03-01", "2028-02-28")).toBe(2);
    expect(daysToExpiry("2028-01-01", "2027-12-31")).toBe(1);
    expect(daysToExpiry("2028-03-01", "2027-03-01")).toBe(366);
  });
});

describe("cardStatus", () => {
  const today = "2027-03-01";
  const base = { balanceCents: 5000, expiresOn: null, archivedAt: null, today };

  test("active: a balance and no expiry", () => {
    expect(cardStatus(base)).toBe("active");
  });

  test("active: expiry more than 30 days away", () => {
    expect(cardStatus({ ...base, expiresOn: "2027-04-01" })).toBe("active"); // 31 days
  });

  test("expiring: within 30 days, including the 30th day and the expiry day itself", () => {
    expect(cardStatus({ ...base, expiresOn: "2027-03-31" })).toBe("expiring"); // 30 days
    expect(cardStatus({ ...base, expiresOn: "2027-03-02" })).toBe("expiring");
    expect(cardStatus({ ...base, expiresOn: today })).toBe("expiring");
  });

  test("expired: the day after the expiry date", () => {
    expect(cardStatus({ ...base, expiresOn: "2027-02-28" })).toBe("expired");
  });

  test("empty: a balance of exactly 0", () => {
    expect(cardStatus({ ...base, balanceCents: 0 })).toBe("empty");
  });

  test("a negative balance is active, not empty", () => {
    expect(cardStatus({ ...base, balanceCents: -600 })).toBe("active");
  });

  describe("precedence: archived > expired > empty > expiring > active", () => {
    test("archived beats everything", () => {
      expect(cardStatus({ ...base, archivedAt: "2027-02-01T00:00:00Z" })).toBe("archived");
      expect(cardStatus({ ...base, archivedAt: "2027-02-01T00:00:00Z", expiresOn: "2027-01-01", balanceCents: 0 })).toBe("archived");
    });

    test("expired beats empty", () => {
      expect(cardStatus({ ...base, expiresOn: "2027-02-01", balanceCents: 0 })).toBe("expired");
    });

    test("empty beats expiring", () => {
      expect(cardStatus({ ...base, expiresOn: "2027-03-10", balanceCents: 0 })).toBe("empty");
    });

    test("expiring beats active, also for a negative balance", () => {
      expect(cardStatus({ ...base, expiresOn: "2027-03-10", balanceCents: -100 })).toBe("expiring");
    });
  });
});

describe("balanceOf against a reference implementation (property-style)", () => {
  /** Small seeded PRNG (mulberry32), so a failure reproduces from its seed. */
  function prng(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /**
   * The spec read literally (§5), written as differently from balanceOf as is
   * reasonable: no sorting, a linear scan for the latest check, and a sum over
   * whatever is "after" it.
   */
  function referenceBalance(entries: Entry[]): number {
    const isLater = (a: Entry, b: Entry) => {
      const ta = new Date(a.occurredAt).getTime();
      const tb = new Date(b.occurredAt).getTime();
      return ta > tb || (ta === tb && a.id > b.id);
    };
    const isVoided = (e: Entry) => e.kind !== "void" && entries.some((v) => v.kind === "void" && v.refEntryId === e.id);
    const counted = entries.filter((e) => e.kind !== "void" && !isVoided(e));
    let latest: Entry | undefined;
    for (const e of counted) {
      if (e.kind === "check" && (latest === undefined || isLater(e, latest))) latest = e;
    }
    if (!latest) return 0;
    let total = latest.amountCents;
    for (const e of counted) {
      if (!isLater(e, latest)) continue;
      if (e.kind === "spend") total -= e.amountCents;
      if (e.kind === "topup") total += e.amountCents;
    }
    return total;
  }

  function randomLedger(random: () => number): Entry[] {
    const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]!;
    const count = Math.floor(random() * 25);
    const entries: Entry[] = [];
    for (let i = 0; i < count; i++) {
      // Few distinct minutes and short ids, so ties on time are common.
      const minute = Math.floor(random() * 6);
      const id = `${pick(["a", "b", "c", "d"])}${i}`;
      const kind = pick(["check", "spend", "spend", "topup", "void"] as const);
      const amountCents = kind === "void" ? 0 : Math.floor(random() * 10_000) + (kind === "check" ? 0 : 1);
      // Voids name any earlier entry — including voids and already-voided ones —
      // or, now and then, nothing that exists.
      const refEntryId = kind === "void" ? (entries.length > 0 && random() > 0.1 ? pick(entries).id : "missing") : null;
      entries.push({ id, cardId: CARD, kind, amountCents, refEntryId, note: null, occurredAt: at(minute), createdBy: "u" });
    }
    // Shuffle (Fisher–Yates), so input order never matches ledger order by accident.
    for (let i = entries.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [entries[i], entries[j]] = [entries[j]!, entries[i]!];
    }
    return entries;
  }

  test("agrees on 2000 random ledgers", () => {
    for (let seed = 1; seed <= 2000; seed++) {
      const entries = randomLedger(prng(seed));
      const expected = referenceBalance(entries);
      expect({ seed, balance: balanceOf(entries) }).toEqual({ seed, balance: expected });
      expect(history(entries)[0]?.balanceAfterCents ?? 0).toBe(expected);
    }
  });
});
