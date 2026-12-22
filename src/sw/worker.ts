// The service worker (docs/spec.md §6). It keeps the app itself, never the
// data: the shell and the built assets are precached, and both come from the
// cache first. Every navigation is answered with the cached shell at once
// (the shell is the same page for every address), and a fresh copy is
// fetched behind it for next time. Network-first would leave a blank screen
// for as long as a shop's one bar of signal takes to give up. Nothing else is touched: /api/* and server-function calls
// (/_serverFn/*) always go to the network, so a card number or a PIN can
// never end up in Cache Storage. The data lives in IndexedDB (src/client/).
//
// Built only for production, by ./plugin.ts.

import { isSkipWaiting } from "./message";

export type SwConfig = {
  /** Build hash. Names the precache; a new one evicts the old on activate. */
  version: string;
  /** The URL whose response is the SPA shell. */
  shell: string;
  /** Same-origin paths cached on install, e.g. "/assets/index-abc.js". */
  precache: string[];
};

/** The slice of `Request` the policies read. */
export type RequestLike = { method: string; url: string; mode: string };

/** The slice of `Cache` used. */
export type CacheLike = {
  match: (request: RequestLike | string) => Promise<Response | undefined>;
  put: (request: RequestLike | string, response: Response) => Promise<void>;
  addAll: (requests: string[]) => Promise<void>;
};

/** The slice of `CacheStorage` used. */
export type CacheStorageLike = {
  open: (name: string) => Promise<CacheLike>;
  keys: () => Promise<string[]>;
  delete: (name: string) => Promise<boolean>;
};

export type ExtendableEventLike = { waitUntil: (promise: Promise<unknown>) => void };
/** The slice of a `message` event the worker reads. */
export type MessageEventLike = { data: unknown };
export type FetchEventLike = ExtendableEventLike & {
  request: RequestLike;
  respondWith: (response: Promise<Response> | Response) => void;
};

/** The slice of `ServiceWorkerGlobalScope` used. */
export type ServiceWorkerScopeLike = {
  location: { origin: string };
  caches: CacheStorageLike;
  fetch: (request: RequestLike | string) => Promise<Response>;
  skipWaiting: () => Promise<void>;
  clients: { claim: () => Promise<void> };
  addEventListener: {
    (type: "install", listener: (event: ExtendableEventLike) => void): void;
    (type: "activate", listener: (event: ExtendableEventLike) => void): void;
    (type: "fetch", listener: (event: FetchEventLike) => void): void;
    (type: "message", listener: (event: MessageEventLike) => void): void;
  };
};

export const CACHE_PREFIX = "tally-";

/** The name of the precache for a build. Pure. */
export function precacheName(version: string): string {
  return `${CACHE_PREFIX}precache-${version}`;
}

/** Paths that are always the network's: API routes and server functions. */
export const NEVER_CACHED = ["/api/", "/_serverFn/"] as const;

export type Policy = "navigation" | "asset" | "passthrough";

/** Which policy handles a request. Pure. `precache` holds same-origin paths. */
export function classifyRequest(request: RequestLike, origin: string, precache: ReadonlySet<string>): Policy {
  if (request.method !== "GET") return "passthrough";
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return "passthrough";
  }
  if (url.origin !== origin) return "passthrough";
  const path = url.pathname;
  if (NEVER_CACHED.some((prefix) => path.startsWith(prefix))) return "passthrough";
  if (request.mode === "navigate") return "navigation";
  if (path.startsWith("/assets/") || precache.has(path)) return "asset";
  return "passthrough";
}

/**
 * Whether every built asset a shell names (`/assets/...` in a `src` or
 * `href`) is one this worker precached, i.e. the shell is from the same
 * build. Pure.
 */
export function assetsAllPrecached(html: string, precache: ReadonlySet<string>): boolean {
  for (const match of html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)/g)) if (!precache.has(match[1]!)) return false;
  return true;
}

/** A same-origin 503 for when neither the network nor a cache can answer. */
function offlineResponse(): Response {
  return new Response("offline", { status: 503, statusText: "Service Unavailable", headers: { "content-type": "text/plain" } });
}

/** Wire the install, activate, message and fetch handlers onto `scope`. */
export function installServiceWorker(scope: ServiceWorkerScopeLike, config: SwConfig): void {
  const precache = new Set(config.precache);
  const precacheCache = precacheName(config.version);

  // No skipWaiting here: a new worker installs and then waits, so a deploy
  // never pulls the assets out from under a page that is already running (the
  // activate below deletes the old precache). The page offers the update and
  // sends SKIP_WAITING when it is taken. On a first install there is nothing
  // to wait behind, so the worker activates at once and claims the page.
  scope.addEventListener("install", (event) => {
    event.waitUntil(scope.caches.open(precacheCache).then((cache) => cache.addAll([config.shell, ...config.precache])));
  });

  scope.addEventListener("message", (event) => {
    if (isSkipWaiting(event.data)) void scope.skipWaiting();
  });

  scope.addEventListener("activate", (event) => {
    event.waitUntil(
      scope.caches
        .keys()
        .then((names) => Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX) && name !== precacheCache).map((name) => scope.caches.delete(name))))
        .then(() => scope.clients.claim())
    );
  });

  // A new deploy still arrives the usual way: the browser checks /sw.js on
  // navigation, a changed worker installs with its own precache, and the page
  // offers to reload (src/lib/sw.ts). So the refresh below only keeps this
  // build's shell fresh, and keeps a newer build's shell out of this cache:
  // that one names assets this cache doesn't hold, and offline it would load
  // nothing.
  const refreshShell = async (request: RequestLike): Promise<void> => {
    try {
      const response = await scope.fetch(request);
      if (!response.ok || !(response.headers.get("content-type") ?? "").includes("text/html")) return;
      if (!assetsAllPrecached(await response.clone().text(), precache)) return;
      const cache = await scope.caches.open(precacheCache);
      await cache.put(config.shell, response);
    } catch {
      // Offline, or lie-fi that gave up: the cached shell stays.
    }
  };

  const navigation = async (request: RequestLike, event: ExtendableEventLike): Promise<Response> => {
    const cache = await scope.caches.open(precacheCache);
    const cached = await cache.match(config.shell);
    if (cached) {
      event.waitUntil(refreshShell(request));
      return cached;
    }
    // Nothing cached yet (the worker's first install hasn't finished): the network or nothing.
    try {
      return await scope.fetch(request);
    } catch {
      return offlineResponse();
    }
  };

  const cacheFirst = async (request: RequestLike): Promise<Response> => {
    const cache = await scope.caches.open(precacheCache);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await scope.fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  };

  scope.addEventListener("fetch", (event) => {
    switch (classifyRequest(event.request, scope.location.origin, precache)) {
      case "navigation":
        event.respondWith(navigation(event.request, event));
        return;
      case "asset":
        event.respondWith(cacheFirst(event.request));
        return;
      case "passthrough":
        return;
    }
  });
}
