// The signed-in user, for every server function and API route (docs/spec.md §7.2).

import { getRequestHeaders } from "@tanstack/react-start/server";
import { HttpError } from "../core/errors";
import { getAuth } from "./auth";

export type SessionUser = { id: string; name: string; isAdmin: boolean };

export class UnauthorizedError extends HttpError {
  override readonly status = 401;
  constructor() {
    super(401, "Sign in to continue");
    this.name = "UnauthorizedError";
  }
}

/** The user behind `headers`' session cookie, or null. For API routes, which hold their request. */
export async function sessionUser(headers: Headers): Promise<SessionUser | null> {
  const session = await getAuth().api.getSession({ headers });
  if (!session) return null;
  const { id, name, isAdmin } = session.user;
  return { id, name, isAdmin: isAdmin === true };
}

/**
 * The id of the current request's session, for telling it apart from the
 * person's others. The row's id, not the token that signs in. Throws like `requireUser`.
 */
export async function currentSessionId(): Promise<string> {
  const session = await getAuth().api.getSession({ headers: getRequestHeaders() });
  if (!session) throw new UnauthorizedError();
  return session.session.id;
}

/** The user behind the current request, or throws UnauthorizedError. */
export async function requireUser(): Promise<SessionUser> {
  const user = await sessionUser(getRequestHeaders());
  if (!user) throw new UnauthorizedError();
  return user;
}
