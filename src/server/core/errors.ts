// Client-safe: no bun:sqlite, so pages may import it to tell refusals apart.

/** A refusal with the HTTP status it answers with. Messages are written for the person, and never carry a secret. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = "HttpError";
  }
}

/**
 * No such thing, or not yours: one error for both, so a refusal reveals
 * nothing about whether an id exists (docs/spec.md §7.2).
 */
export class NotFoundError extends HttpError {
  constructor() {
    super(404, "Not found");
  }
}

/** You can see it, but your role does not let you do this. */
export class ForbiddenError extends HttpError {
  constructor(message = "You can't do that") {
    super(403, message);
  }
}

/** The request is valid but the current state forbids it, such as the last owner leaving. */
export class ConflictError extends HttpError {
  constructor(message: string) {
    super(409, message);
  }
}

export class BadRequestError extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

export class TooManyRequestsError extends HttpError {
  constructor(message = "Too many attempts. Try again in a few minutes.") {
    super(429, message);
  }
}

/** The HTTP status an error carries, when it is one of these refusals. Pure. */
export function httpStatusOf(error: unknown): number | undefined {
  if (error instanceof HttpError) return error.status;
  if (error instanceof Error && "status" in error && typeof error.status === "number") return error.status;
  return undefined;
}

export const UNEXPECTED = "Something went wrong. Try again.";

/** The first issue's message, when `message` is a validator's JSON list of issues (how Start reports a failed zod check). Pure. */
function firstIssue(message: string): string | undefined {
  if (!message.startsWith("[")) return undefined;
  try {
    const issues = JSON.parse(message) as unknown;
    const first = Array.isArray(issues) ? (issues[0] as { message?: unknown } | undefined) : undefined;
    return typeof first?.message === "string" ? first.message : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a server function's caller may see of an error. Pure.
 * - Tally's own refusals (`HttpError`), written for people, pass through.
 * - A failed input check becomes a 400 with its first issue's message only,
 *   never the whole list (which names fields and limits, and echoes nothing
 *   useful to a person).
 * - Anything else is a bug or an outage, and its message may carry anything
 *   (a SQL fragment, a path, a value), so the caller gets `UNEXPECTED`.
 * Responses and other non-errors (redirects, not-found markers) pass through.
 */
export function publicError(error: unknown): unknown {
  if (error instanceof HttpError || !(error instanceof Error)) return error;
  const issue = firstIssue(error.message);
  if (issue !== undefined) return new BadRequestError(issue);
  return new HttpError(500, UNEXPECTED);
}
