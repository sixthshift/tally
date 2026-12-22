// Test-side plumbing for server functions.
//
// Under vitest the Start compiler runs in its server environment: the module
// that declares `createServerFn(...).handler(fn)` keeps only an RPC stub, and
// the real handler lives in a split module (`<file>?tss-serverfn-split`)
// normally reached through the server-function manifest. vitest has no
// manifest, so `callServerFn` reads the stub's id (dev mode encodes the split
// module path and export name), imports that module, and runs the export
// inside a fake Start request, the way the request handler does. The request
// carries whatever headers the test gives it, so `requireUser()` reads a real
// session cookie.

import { AsyncLocalStorage } from "node:async_hooks";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWithStartContext, type StartStorageContext } from "@tanstack/start-storage-context";
import { serializeSignedCookie } from "better-call";
import { afterEach, beforeEach } from "vitest";
import { getAuth } from "../../src/server/auth/auth";
import { closeDb } from "../../src/server/core/db";

/**
 * Point DATA_DIR at a fresh temp directory for every test in the file and
 * close the cached database between them. Call at a test file's top level.
 */
export function useTempDataDir(): { readonly dir: string } {
  let dir = "";
  let previous: string | undefined;
  beforeEach(() => {
    closeDb();
    previous = process.env.DATA_DIR;
    dir = mkdtempSync(join(tmpdir(), "tally-test-"));
    process.env.DATA_DIR = dir;
  });
  afterEach(() => {
    closeDb();
    if (previous === undefined) delete process.env.DATA_DIR;
    else process.env.DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get dir() {
      return dir;
    },
  };
}

/**
 * A `Cookie` header for a fresh real session of `userId`, signed the way
 * Better Auth signs its own, so `requireUser()` takes the production path.
 */
export async function sessionCookie(userId: string): Promise<string> {
  const ctx = await getAuth().$context;
  const session = await ctx.internalAdapter.createSession(userId);
  const cookie = await serializeSignedCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret);
  return cookie.split(";")[0]!;
}

type Fetcher = ((opts?: any) => Promise<any>) & { method?: "GET" | "POST"; serverFnMeta?: { id: string } };
type DataOf<F extends Fetcher> = Parameters<F>[0] extends { data?: infer D } ? D : never;
type ServerAction = (opts: { method: string; data: unknown; context: Record<string, unknown> }) => Promise<{ result: unknown; error: unknown }>;

/** Decode a dev-mode server function id into its split module and export. Pure. */
export function decodeServerFnId(id: string): { file: string; export: string } {
  const decoded = JSON.parse(Buffer.from(id, "base64url").toString("utf8")) as { file?: string; export?: string };
  if (typeof decoded.file !== "string" || typeof decoded.export !== "string") {
    throw new Error(`Server function id ${id} does not decode to {file, export}`);
  }
  return { file: decoded.file, export: decoded.export };
}

async function resolveAction(fn: Fetcher): Promise<ServerAction> {
  const id = fn.serverFnMeta?.id;
  if (!id) throw new Error("Not a compiled server function: no serverFnMeta.id. Declare it with createServerFn at module top level.");
  const target = decodeServerFnId(id);
  const mod = (await import(/* @vite-ignore */ target.file)) as Record<string, unknown>;
  const action = mod[target.export];
  if (typeof action !== "function") throw new Error(`${target.file} has no export ${target.export}`);
  return action as ServerAction;
}

// The store behind `getRequest()`/`getRequestHeaders()` in @tanstack/react-start/server,
// shared through a global symbol so this copy and Start's are one.
const EVENT_STORAGE = Symbol.for("tanstack-start:event-storage");
function eventStorage(): AsyncLocalStorage<{ request: Request; requestUrl: URL }> {
  const g = globalThis as Record<symbol, unknown>;
  g[EVENT_STORAGE] ??= new AsyncLocalStorage();
  return g[EVENT_STORAGE] as AsyncLocalStorage<{ request: Request; requestUrl: URL }>;
}

function fakeStartContext(request: Request): StartStorageContext {
  return {
    getRouter: () => {
      throw new Error("No router in server function tests");
    },
    request,
    startOptions: undefined,
    contextAfterGlobalMiddlewares: {},
    executedRequestMiddlewares: new Set(),
    handlerType: "serverFn",
  };
}

/**
 * Invoke a server function's server side directly: validator, middleware and
 * handler run exactly as under a request with `headers` (pass a session
 * cookie to be signed in). Resolves with the handler's result; rejects with
 * whatever the chain threw.
 */
export async function callServerFn<F extends Fetcher>(fn: F, data?: DataOf<F>, headers: HeadersInit = {}): Promise<Awaited<ReturnType<F>>> {
  const method = fn.method ?? "GET";
  const action = await resolveAction(fn);
  const request = new Request("http://localhost:9977/_serverFn/test", { method, headers });
  const outcome = await eventStorage().run({ request, requestUrl: new URL(request.url) }, () =>
    runWithStartContext(fakeStartContext(request), () => action({ method, data, context: {} }))
  );
  if (outcome.error) throw outcome.error;
  return outcome.result as Awaited<ReturnType<F>>;
}

/** `callServerFn` as one signed-in person. */
export function asUser(cookie: string) {
  return <F extends Fetcher>(fn: F, data?: DataOf<F>) => callServerFn(fn, data, { cookie });
}
