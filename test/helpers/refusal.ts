import { expect } from "vitest";

/** What a caller learns from a refusal: its status and its message. */
export async function refusalOf(call: () => Promise<unknown>): Promise<{ status: unknown; message: unknown }> {
  try {
    await call();
  } catch (error) {
    const e = error as { status?: unknown; message?: unknown };
    return { status: e.status, message: e.message };
  }
  throw new Error("Expected a refusal, but the call succeeded");
}

/**
 * docs/spec.md §7.2: someone else's id and an id that exists nowhere are
 * refused alike, as 404, so a refusal never confirms that an id is real.
 */
export async function expectSameRefusal(theirs: () => Promise<unknown>, nobodys: () => Promise<unknown>): Promise<void> {
  const a = await refusalOf(theirs);
  const b = await refusalOf(nobodys);
  expect(a).toEqual({ status: 404, message: "Not found" });
  expect(b).toEqual(a);
}
