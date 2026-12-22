// Dates as Tally shows them, checked in a time zone west of Greenwich (where
// treating "2027-03-12" as UTC midnight would show the 11th) and across
// daylight-saving changes, month ends and year ends.
import { afterAll, describe, expect, test } from "vitest";
import { daysBetween, formatDate, formatRelative, isDateOnly, toDateOnly } from "../../src/lib/dates";

// Set at load, not in beforeAll: the describe blocks below build their dates
// while the file is collected, which is before any hook runs.
const savedTz = process.env.TZ;
process.env.TZ = "America/Los_Angeles";
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

/** A moment in the device's (Los Angeles) local time. */
const local = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute);

describe("formatDate", () => {
  test("formats a calendar date as written, whatever the time zone", () => {
    expect(formatDate("2027-03-12")).toBe("12 Mar 2027");
    expect(formatDate("2027-01-01")).toBe("1 Jan 2027");
    expect(formatDate("2026-12-31")).toBe("31 Dec 2026");
  });

  test("abbreviates every month the same way, September included", () => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    months.forEach((name, i) => {
      expect(formatDate(`2027-${String(i + 1).padStart(2, "0")}-15`)).toBe(`15 ${name} 2027`);
    });
  });

  test("shows a timestamp as the device's local calendar day", () => {
    // 05:00 UTC on 1 Jan is still 31 Dec in Los Angeles.
    expect(formatDate("2027-01-01T05:00:00Z")).toBe("31 Dec 2026");
    expect(formatDate(local(2027, 3, 12, 23, 59))).toBe("12 Mar 2027");
  });

  test("accepts leap days only in leap years", () => {
    expect(formatDate("2028-02-29")).toBe("29 Feb 2028");
    expect(isDateOnly("2027-02-29")).toBe(false);
    expect(isDateOnly("2000-02-29")).toBe(true);
    expect(isDateOnly("1900-02-29")).toBe(false);
  });

  test("refuses things that aren't dates", () => {
    expect(() => formatDate("not a date")).toThrow(RangeError);
    expect(() => formatDate(new Date(Number.NaN))).toThrow(RangeError);
    expect(isDateOnly("2027-13-01")).toBe(false);
    expect(isDateOnly("2027-04-31")).toBe(false);
    expect(isDateOnly("2027-00-10")).toBe(false);
    expect(isDateOnly("2027-1-5")).toBe(false);
  });
});

describe("toDateOnly", () => {
  test("is the local calendar day, zero-padded", () => {
    expect(toDateOnly(local(2027, 3, 5, 0, 1))).toBe("2027-03-05");
    expect(toDateOnly(local(2026, 12, 31, 23, 59))).toBe("2026-12-31");
  });

  test("doesn't jump to tomorrow late in the evening, as toISOString would", () => {
    const evening = local(2027, 3, 5, 20);
    expect(evening.toISOString().slice(0, 10)).toBe("2027-03-06");
    expect(toDateOnly(evening)).toBe("2027-03-05");
  });
});

describe("daysBetween", () => {
  test("counts whole days, positive forwards and negative backwards", () => {
    expect(daysBetween("2027-03-01", "2027-03-13")).toBe(12);
    expect(daysBetween("2027-03-13", "2027-03-01")).toBe(-12);
    expect(daysBetween("2027-03-01", "2027-03-01")).toBe(0);
  });

  test("crosses month ends, including February", () => {
    expect(daysBetween("2027-01-31", "2027-02-01")).toBe(1);
    expect(daysBetween("2027-02-28", "2027-03-01")).toBe(1);
    expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2);
  });

  test("crosses year ends and whole years", () => {
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2027-01-01", "2028-01-01")).toBe(365);
    expect(daysBetween("2028-01-01", "2029-01-01")).toBe(366);
  });

  test("isn't thrown off by daylight saving changes", () => {
    // Los Angeles springs forward on 14 Mar 2027 and falls back on 7 Nov 2027.
    expect(daysBetween("2027-03-13", "2027-03-15")).toBe(2);
    expect(daysBetween("2027-11-06", "2027-11-08")).toBe(2);
  });

  test("refuses anything that isn't YYYY-MM-DD", () => {
    expect(() => daysBetween("2027-02-30", "2027-03-01")).toThrow(RangeError);
    expect(() => daysBetween("2027-03-01", "2027-03-01T00:00:00Z")).toThrow(RangeError);
    expect(() => daysBetween("", "2027-03-01")).toThrow(RangeError);
  });
});

describe("formatRelative", () => {
  const now = local(2027, 3, 12, 15, 0);
  const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
  const MIN = 60_000;
  const HOUR = 60 * MIN;

  test("under a minute is just now", () => {
    expect(formatRelative(ago(0), now)).toBe("just now");
    expect(formatRelative(ago(59_999), now)).toBe("just now");
  });

  test("minutes, then hours, rounded down", () => {
    expect(formatRelative(ago(MIN), now)).toBe("1 min ago");
    expect(formatRelative(ago(5 * MIN + 30_000), now)).toBe("5 min ago");
    expect(formatRelative(ago(59 * MIN), now)).toBe("59 min ago");
    expect(formatRelative(ago(HOUR), now)).toBe("1 h ago");
    expect(formatRelative(ago(2 * HOUR + 59 * MIN), now)).toBe("2 h ago");
    expect(formatRelative(ago(23 * HOUR + 59 * MIN), now)).toBe("23 h ago");
  });

  test("hours win over the calendar within a day, so 11 pm seen at 1 am reads 2 h ago", () => {
    expect(formatRelative(local(2027, 3, 11, 23), local(2027, 3, 12, 1))).toBe("2 h ago");
  });

  test("the previous calendar day, a day or more ago, is yesterday", () => {
    expect(formatRelative(local(2027, 3, 11, 9), now)).toBe("yesterday");
    expect(formatRelative(local(2027, 3, 11, 0, 5), local(2027, 3, 12, 23))).toBe("yesterday");
  });

  test("two to six days back counts days, by the calendar", () => {
    expect(formatRelative(local(2027, 3, 10, 18), local(2027, 3, 12, 1))).toBe("2 days ago");
    expect(formatRelative(local(2027, 3, 6, 9), now)).toBe("6 days ago");
  });

  test("a week or more back shows the date", () => {
    expect(formatRelative(local(2027, 3, 5, 9), now)).toBe("5 Mar 2027");
    expect(formatRelative(local(2026, 12, 25, 9), now)).toBe("25 Dec 2026");
  });

  test("counts across a month end and a year end", () => {
    expect(formatRelative(local(2027, 2, 28, 20), local(2027, 3, 1, 21))).toBe("yesterday");
    expect(formatRelative(local(2026, 12, 31, 10), local(2027, 1, 2, 10))).toBe("2 days ago");
  });

  test("counts across daylight saving, when a day is 23 hours long", () => {
    // 13 Mar 22:00 to 14 Mar 23:00 is 24 real hours, but the clocks went forward between.
    expect(formatRelative(local(2027, 3, 13, 22), local(2027, 3, 14, 23))).toBe("yesterday");
  });

  test("a clock a little fast reads just now; far in the future shows the date", () => {
    expect(formatRelative(new Date(now.getTime() + 30_000), now)).toBe("just now");
    expect(formatRelative(new Date(now.getTime() + 2 * HOUR), now)).toBe("12 Mar 2027");
  });

  test("refuses a timestamp that doesn't parse", () => {
    expect(() => formatRelative("yesterday-ish", now)).toThrow(RangeError);
  });
});
