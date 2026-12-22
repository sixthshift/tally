import { customType } from "drizzle-orm/sqlite-core";

/**
 * A timestamp Better Auth reads and writes as a `Date`, stored as ISO-8601 UTC
 * text like every other timestamp in Tally (docs/spec.md §4). Comparisons
 * against it bind through the same encoder, and ISO text sorts as time does.
 */
export const isoDate = customType<{ data: Date; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => value.toISOString(),
  fromDriver: (value) => new Date(value),
});

/** Now, as the ISO-8601 UTC text Tally's own tables store. */
export function nowIso(now: Date = new Date()): string {
  return now.toISOString();
}
