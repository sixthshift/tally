// What a server function's caller sees of an error (src/server/core/errors.ts,
// applied to every function by `safeErrors` in src/start.ts). The review's s7
// got Start's whole zod issue list back; an unexpected error's message could
// carry anything.
import { expect, test } from "vitest";
import { z } from "zod";
import { BadRequestError, HttpError, NotFoundError, publicError, TooManyRequestsError, UNEXPECTED } from "../../src/server/core/errors";

test("Tally's own refusals keep their status and words", () => {
  for (const refusal of [new NotFoundError(), new TooManyRequestsError(), new HttpError(403, "That passkey check didn't work. Try again.")]) {
    expect(publicError(refusal)).toBe(refusal);
  }
});

test("a failed input check says its first problem only, as a 400", () => {
  const result = z
    .object({ expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"), pin: z.string().max(16) })
    .safeParse({ expiresOn: "nope", pin: "SECRETPIN".repeat(3) });
  // How Start's validator reports it: the issues as JSON in a plain Error.
  const thrown = new Error(JSON.stringify(result.error!.issues, undefined, 2));
  const shown = publicError(thrown);
  expect(shown).toBeInstanceOf(BadRequestError);
  expect(shown).toMatchObject({ status: 400, message: "Use YYYY-MM-DD" });
});

test("anything else is 'Something went wrong', whatever its message held", () => {
  const shown = publicError(new Error("SQLITE_CONSTRAINT: card.number_enc = 'v1:SECRET'"));
  expect(shown).toMatchObject({ status: 500, message: UNEXPECTED });
  expect(publicError(new TypeError("[not json"))).toMatchObject({ status: 500, message: UNEXPECTED });
});

test("non-errors (redirects, responses) pass through untouched", () => {
  const response = new Response(null, { status: 302 });
  expect(publicError(response)).toBe(response);
});
