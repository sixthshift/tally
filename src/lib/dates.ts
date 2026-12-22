/**
 * Dates as Tally shows them: "12 Mar 2027", and "2 h ago" for recent moments.
 *
 * Two kinds of value come in (spec §4):
 *
 *   - `YYYY-MM-DD` calendar dates, such as a card's expiry. These have no time
 *     zone. They are read from their digits and never passed through `new Date()`,
 *     which would treat them as UTC midnight and show the day before for anyone
 *     west of Greenwich.
 *   - ISO-8601 timestamps, such as when an entry happened. These are moments, and
 *     are shown in the device's own time zone.
 *
 * Month names are spelled out here rather than taken from `Intl`, because en-AU
 * abbreviates September as "Sept" on some engines and "Sep" on others.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

type CalendarDate = { year: number; month: number; day: number };

/** Reads `YYYY-MM-DD`, or returns null if it isn't one or names a day that doesn't exist (such as 2027-02-30). */
function readDateOnly(value: string): CalendarDate | null {
  const match = DATE_ONLY.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  // Day 0 of the next month is the last day of this one. Date.UTC avoids any local-zone shift.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day > daysInMonth ? null : { year, month, day };
}

function requireDateOnly(value: string): CalendarDate {
  const date = readDateOnly(value);
  if (date === null) throw new RangeError(`Expected a YYYY-MM-DD date, got "${value}"`);
  return date;
}

function requireMoment(value: string | Date): Date {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) throw new RangeError(`Expected an ISO-8601 timestamp, got "${String(value)}"`);
  return date;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** True for a real `YYYY-MM-DD` calendar date. */
export function isDateOnly(value: string): boolean {
  return readDateOnly(value) !== null;
}

/**
 * "12 Mar 2027". Takes a `YYYY-MM-DD` date (shown as written), an ISO
 * timestamp or a `Date` (shown as the device's local calendar day).
 * Throws a RangeError for anything else.
 */
export function formatDate(value: string | Date): string {
  if (typeof value === "string") {
    const dateOnly = readDateOnly(value);
    if (dateOnly !== null) return `${dateOnly.day} ${MONTHS[dateOnly.month - 1]} ${dateOnly.year}`;
  }
  const moment = requireMoment(value);
  return `${moment.getDate()} ${MONTHS[moment.getMonth()]} ${moment.getFullYear()}`;
}

/** The device's local calendar day for a moment, as `YYYY-MM-DD`. Defaults to now. */
export function toDateOnly(moment: Date = new Date()): string {
  return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
}

/**
 * Whole days from `from` to `to`, both `YYYY-MM-DD`: positive when `to` is
 * later. `daysBetween("2027-02-28", "2027-03-01")` is 1.
 *
 * Counted on the calendar, so daylight-saving changes can't make a day 23 or 25
 * hours long. Throws a RangeError if either isn't a real date.
 */
export function daysBetween(from: string, to: string): number {
  const a = requireDateOnly(from);
  const b = requireDateOnly(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / MS_PER_DAY);
}

/**
 * How long ago a moment was, for history and the sync line:
 *
 *   under a minute                 "just now"
 *   under an hour                  "5 min ago"
 *   under a day                    "2 h ago"
 *   the previous calendar day      "yesterday"
 *   two to six calendar days back  "3 days ago"
 *   longer ago                     "12 Mar 2027"
 *
 * A moment up to a minute in the future (another phone's clock running fast)
 * reads "just now". Further in the future than that, the date is shown, since
 * "ago" would be a lie.
 */
export function formatRelative(value: string | Date, now: Date = new Date()): string {
  const moment = requireMoment(value);
  const elapsed = now.getTime() - moment.getTime();
  if (elapsed < -60_000) return formatDate(moment);
  if (elapsed < 60_000) return "just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} min ago`;
  if (elapsed < MS_PER_DAY) return `${Math.floor(elapsed / 3_600_000)} h ago`;
  const days = daysBetween(toDateOnly(moment), toDateOnly(now));
  // Only on a 25-hour daylight-saving day can a day have passed within one date.
  if (days < 1) return `${Math.floor(elapsed / 3_600_000)} h ago`;
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return formatDate(moment);
}
