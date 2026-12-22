// The request middleware src/start.ts registers (docs/spec.md §7.5): security
// headers on every response Start answers, and same-origin writes only. The
// bodies run on the server alone; Start compiles them out of the client.
import { createMiddleware } from "@tanstack/react-start";
import { isPrerendering, isProduction, publicUrl } from "./config";
import { HttpError, publicError } from "./errors";
import { newNonce, securityHeaders } from "./headers";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Whether a request may change things: reads always may; a write must carry
 * an `Origin` equal to the public origin. Browsers send `Origin` on every
 * cross-origin request and on same-origin POSTs, so a write without one is
 * not from Tally's own pages. Pure.
 */
export function isSameOriginWrite(request: Request, origin: string): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return true;
  return request.headers.get("Origin") === origin;
}

/** Outermost: hands the nonce to the router (src/router.tsx) and stamps the headers on whatever comes back. */
export const withSecurityHeaders = createMiddleware().server(async ({ next }) => {
  const nonce = newNonce();
  const result = await next({ context: { nonce } });
  // The build's prerender has no public URL to read; its shell is never served with these headers anyway.
  const https = !isPrerendering() && publicUrl().protocol === "https:";
  const headers = securityHeaders({ nonce, https, dev: !isProduction });
  let response = result.response;
  try {
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  } catch {
    // Some responses (a fetched or redirect Response) have immutable headers: rebuild, then stamp.
    response = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
    result.response = response;
  }
  return result;
});

// Start warns in dev when no middleware carries its CSRF marker. This one is
// Tally's CSRF check, so it carries the marker Start's own check would.
const CSRF_MARKER = Symbol.for("tanstack-start:csrf-middleware");

/** Refuses a cross-origin write to a server function or an API route with 403. */
export const sameOriginWrites = createMiddleware().server(async ({ next, request }) => {
  if (!isPrerendering() && !isSameOriginWrite(request, publicUrl().origin)) throw new Response("Forbidden", { status: 403 });
  return next();
});
Object.defineProperty(sameOriginWrites, CSRF_MARKER, { value: true });

/**
 * Every server function's errors, as the caller sees them (`publicError`):
 * Tally's own refusals keep their words; a failed input check says only its
 * first problem; anything unexpected says only "Something went wrong". The
 * unexpected one is logged by name and stack frames, never its message,
 * which could hold a secret (docs/spec.md §7.5).
 */
export const safeErrors = createMiddleware({ type: "function" }).server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    const shown = publicError(error);
    if (shown !== error && shown instanceof HttpError && shown.status === 500 && error instanceof Error) {
      const frames = (error.stack ?? "").split("\n").slice(1).join("\n");
      console.error(`Server function failed: ${error.name}\n${frames}`);
    }
    throw shown;
  }
});
