// The port sync talks to the server through (docs/spec.md §6, §8), and the
// errors that cross it. ../transport.ts is the real adapter over the server
// functions; tests hand the engine a fake. Errors leave an adapter as a
// `TransportError` whose `kind` is all the engine needs.
import { OTHER_USER_MESSAGE, type PostEntriesBatch, type PostEntriesResult, type Snapshot } from "../../domain/sync";
import { httpStatusOf } from "../../server/core/errors";

/** What sync needs from the server: push a batch of entries, pull everything. */
export type Transport = {
  /** At most `MAX_BATCH` entries, all logged by `loggedBy`. Resolves with which were accepted and which refused. `signal` aborts the request (the engine's timeout). */
  postEntries: (batch: PostEntriesBatch, signal?: AbortSignal) => Promise<PostEntriesResult>;
  getSnapshot: (signal?: AbortSignal) => Promise<Snapshot>;
};

/**
 * Why a call failed, in the engine's terms:
 * - `signed-out`: the server answered 401; the session is gone or expired.
 * - `other-user`: the batch was refused whole, because someone else is signed in here now.
 * - `network`: the request never got an answer (no signal, DNS, the server is down).
 * - `server`: the server answered, but with something other than a result.
 */
export type TransportFailure = "signed-out" | "other-user" | "network" | "server";

export class TransportError extends Error {
  constructor(
    readonly kind: TransportFailure,
    options?: { cause?: unknown }
  ) {
    super(`sync transport: ${kind}`, options);
    this.name = "TransportError";
  }
}

// What requireUser() throws (src/server/auth/session.ts), as it arrives in the
// browser: Start re-creates the error from its serialised form, which keeps the
// message and, usually, the `status` field. Both are checked.
const SIGNED_OUT_MESSAGE = "Sign in to continue";

/** The engine's reading of whatever a call threw. Pure. */
export function classifyTransportError(error: unknown): TransportFailure {
  if (error instanceof TransportError) return error.kind;
  if (error instanceof Response) return error.status === 401 ? "signed-out" : "server";
  if (httpStatusOf(error) === 401) return "signed-out";
  if (error instanceof Error && error.message === SIGNED_OUT_MESSAGE) return "signed-out";
  if (httpStatusOf(error) === 409 || (error instanceof Error && error.message === OTHER_USER_MESSAGE)) return "other-user";
  // fetch() rejects with a TypeError when no response came back at all.
  if (error instanceof TypeError) return "network";
  return "server";
}
