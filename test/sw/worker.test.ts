// The service worker against a fake ServiceWorkerGlobalScope, installed
// directly and once more from the real built sw.js (bundled here with the same
// plugin the build uses) evaluated with the fake as `self`. Its promise
// (docs/spec.md §6): the shell and built assets offline, and never an API
// response or a server-function call in Cache Storage.
import { describe, expect, test, vi } from "vitest";
import { SKIP_WAITING } from "../../src/sw/message";
import { buildServiceWorker, precacheList, SHELL_URL, stampVersion, versionOf } from "../../src/sw/plugin";
import {
  assetsAllPrecached,
  type CacheLike,
  classifyRequest,
  type ExtendableEventLike,
  type FetchEventLike,
  installServiceWorker,
  type MessageEventLike,
  precacheName,
  type RequestLike,
  type ServiceWorkerScopeLike,
} from "../../src/sw/worker";

const ORIGIN = "http://tally.local";
const url = (path: string) => `${ORIGIN}${path}`;
const keyOf = (request: RequestLike | string) => (typeof request === "string" ? new URL(request, ORIGIN).href : new URL(request.url, ORIGIN).href);

type Listener<E> = (event: E) => void;

/** A fake scope. `fetch` is a vi.fn the test drives; caches are in-memory maps. */
function fakeScope() {
  const stores = new Map<string, Map<string, Response>>();
  const listeners = {
    install: [] as Listener<ExtendableEventLike>[],
    activate: [] as Listener<ExtendableEventLike>[],
    fetch: [] as Listener<FetchEventLike>[],
    message: [] as Listener<MessageEventLike>[],
  };
  const fetch = vi.fn<(request: RequestLike | string) => Promise<Response>>();

  const openCache = (name: string): CacheLike => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (request) => store.get(keyOf(request))?.clone(),
      put: async (request, response) => void store.set(keyOf(request), response),
      addAll: async (requests) => {
        for (const request of requests) {
          const response = await fetch(url(request));
          if (!response.ok) throw new TypeError(`addAll: ${request} answered ${response.status}`);
          store.set(keyOf(request), response);
        }
      },
    };
  };

  const scope: ServiceWorkerScopeLike = {
    location: { origin: ORIGIN },
    caches: {
      open: async (name) => openCache(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
    },
    fetch,
    skipWaiting: vi.fn(async () => {}),
    clients: { claim: vi.fn(async () => {}) },
    addEventListener: ((type: keyof typeof listeners, listener: Listener<never>) => {
      listeners[type].push(listener as never);
    }) as unknown as ServiceWorkerScopeLike["addEventListener"],
  };

  const extendable = () => {
    const pending: Promise<unknown>[] = [];
    return { event: { waitUntil: (promise: Promise<unknown>) => void pending.push(promise) }, settle: () => Promise.all(pending) };
  };

  return {
    scope,
    fetch,
    stores,
    cached: (name: string, path: string) => stores.get(name)?.get(keyOf(path)),
    /** Every URL in every cache. */
    allCachedUrls: () => [...stores.values()].flatMap((store) => [...store.keys()]),
    async install() {
      const { event, settle } = extendable();
      for (const listener of listeners.install) listener(event);
      await settle();
    },
    async activate() {
      const { event, settle } = extendable();
      for (const listener of listeners.activate) listener(event);
      await settle();
    },
    post(data: unknown) {
      for (const listener of listeners.message) listener({ data });
    },
    /** Dispatch a fetch event and return what was handed to respondWith, without waiting on its waitUntil work. */
    async respondedWith(request: RequestLike): Promise<Response | null> {
      let handled: Promise<Response> | Response | null = null;
      const fetchEvent: FetchEventLike = {
        waitUntil: () => {},
        request,
        respondWith: (response) => {
          handled = response;
        },
      };
      for (const listener of listeners.fetch) listener(fetchEvent);
      return handled === null ? null : await handled;
    },
    /** Dispatch a fetch event; resolves to the response handed to respondWith, or null when none was. */
    async dispatch(request: RequestLike): Promise<Response | null> {
      let handled: Promise<Response> | Response | null = null;
      const { event, settle } = extendable();
      const fetchEvent: FetchEventLike = {
        ...event,
        request,
        respondWith: (response) => {
          handled = response;
        },
      };
      for (const listener of listeners.fetch) listener(fetchEvent);
      await settle();
      return handled === null ? null : await handled;
    },
  };
}

const request = (path: string, init: Partial<RequestLike> = {}): RequestLike => ({ method: "GET", url: url(path), mode: "cors", ...init });
const ok = (body: string, type = "text/plain") => new Response(body, { status: 200, headers: { "content-type": type } });
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

const config = { version: "abc123", shell: SHELL_URL, precache: ["/assets/index-abc.js", "/assets/styles-def.css", "/manifest.webmanifest"] };
const PRECACHE = precacheName(config.version);

/** A scope answering every URL with a 200 whose body is its path. */
function installedScope() {
  const world = fakeScope();
  world.fetch.mockImplementation(async (req) => ok(`body of ${new URL(keyOf(req)).pathname}`, "text/html"));
  installServiceWorker(world.scope, config);
  return world;
}

describe("classifyRequest", () => {
  const precache = new Set(config.precache);
  test.each<[string, RequestLike, string]>([
    ["navigation", request("/cards/abc", { mode: "navigate" }), "navigation"],
    ["built asset under /assets/", request("/assets/anything-xyz.js"), "asset"],
    ["precached public file", request("/manifest.webmanifest"), "asset"],
    ["server function GET (the snapshot)", request("/_serverFn/getSnapshot?payload=%7B%7D"), "passthrough"],
    ["server function POST", request("/_serverFn/abc", { method: "POST" }), "passthrough"],
    ["API GET (a photo)", request("/api/photos/1"), "passthrough"],
    ["API navigation", request("/api/health", { mode: "navigate" }), "passthrough"],
    ["auth API", request("/api/auth/get-session"), "passthrough"],
    ["cross-origin GET", { method: "GET", url: "https://example.com/assets/x.js", mode: "cors" }, "passthrough"],
    ["unparseable URL", { method: "GET", url: "not a url", mode: "cors" }, "passthrough"],
  ])("%s", (_name, req, policy) => {
    expect(classifyRequest(req, ORIGIN, precache)).toBe(policy);
  });
});

describe("install and activate", () => {
  test("install precaches the shell and every listed asset, and then waits", async () => {
    const world = installedScope();
    await world.install();
    expect(world.cached(PRECACHE, "/")).toBeDefined();
    for (const path of config.precache) expect(world.cached(PRECACHE, path), path).toBeDefined();
    expect(world.fetch).toHaveBeenCalledTimes(1 + config.precache.length);
    expect(world.scope.skipWaiting).not.toHaveBeenCalled();
  });

  test("the skip-waiting message, and only that message, takes over", async () => {
    const world = installedScope();
    await world.install();
    world.post({ type: "something-else" });
    world.post("tally:skip-waiting");
    world.post(null);
    expect(world.scope.skipWaiting).not.toHaveBeenCalled();
    world.post(SKIP_WAITING);
    expect(world.scope.skipWaiting).toHaveBeenCalledTimes(1);
  });

  test("activate drops older Tally caches, keeps other origins' caches, and claims clients", async () => {
    const world = installedScope();
    world.stores.set(precacheName("old"), new Map());
    world.stores.set("tally-data-v1", new Map());
    world.stores.set("someone-elses", new Map());
    await world.install();
    await world.activate();
    expect([...world.stores.keys()].sort()).toEqual([PRECACHE, "someone-elses"].sort());
    expect(world.scope.clients.claim).toHaveBeenCalledTimes(1);
  });
});

describe("fetch", () => {
  test("a navigation gets the cached shell at once, even while the network hangs", async () => {
    const world = installedScope();
    await world.install();
    // Lie-fi: the request is accepted and never answered.
    world.fetch.mockImplementation(() => new Promise<Response>(() => {}));
    const handled = await world.respondedWith(request("/cards/abc", { mode: "navigate" }));
    const response = await Promise.race([handled, new Promise<null>((resolve) => setTimeout(() => resolve(null), 50))]);
    expect(await response?.text()).toBe("body of /");
  });

  test("behind it, a fresh shell from the same build replaces the cached one", async () => {
    const world = installedScope();
    await world.install();
    const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html" } });
    world.fetch.mockResolvedValueOnce(html('<script src="/assets/index-abc.js"></script> fresh'));
    expect(await (await world.dispatch(request("/", { mode: "navigate" })))?.text()).toBe("body of /");
    expect(await world.cached(PRECACHE, "/")?.text()).toContain("fresh");
  });

  test("a shell from a newer build, or an error page, never replaces the cached one", async () => {
    const world = installedScope();
    await world.install();
    world.fetch.mockResolvedValueOnce(new Response('<script src="/assets/index-NEW.js"></script>', { status: 200, headers: { "content-type": "text/html" } }));
    await world.dispatch(request("/", { mode: "navigate" }));
    world.fetch.mockResolvedValueOnce(new Response("oops", { status: 502, headers: { "content-type": "text/html" } }));
    await world.dispatch(request("/", { mode: "navigate" }));
    expect(await world.cached(PRECACHE, "/")?.text()).toBe("body of /");
  });

  test("with no shell cached yet, a navigation goes to the network", async () => {
    const world = fakeScope();
    installServiceWorker(world.scope, config);
    world.fetch.mockResolvedValueOnce(new Response("from the network", { status: 200 }));
    expect(await (await world.dispatch(request("/cards/x", { mode: "navigate" })))?.text()).toBe("from the network");
  });

  test("assetsAllPrecached: every /assets/ path a shell names must be precached", () => {
    const precache = new Set(config.precache);
    expect(assetsAllPrecached('<link href="/assets/styles-def.css"><script src="/assets/index-abc.js">', precache)).toBe(true);
    expect(assetsAllPrecached('<script src="/assets/index-zzz.js">', precache)).toBe(false);
    expect(assetsAllPrecached('<link href="/manifest.webmanifest">', precache)).toBe(true);
  });

  test("offline, any navigation gets the cached shell", async () => {
    const world = installedScope();
    await world.install();
    world.fetch.mockImplementation(offline);
    const response = await world.dispatch(request("/cards/abc", { mode: "navigate" }));
    expect(await response?.text()).toBe("body of /");
  });

  test("offline with no shell cached answers a 503 rather than throwing", async () => {
    const world = fakeScope();
    world.fetch.mockImplementation(offline);
    installServiceWorker(world.scope, config);
    expect((await world.dispatch(request("/", { mode: "navigate" })))?.status).toBe(503);
  });

  test("a precached asset comes from the cache; an unlisted one is fetched once and kept", async () => {
    const world = installedScope();
    await world.install();
    world.fetch.mockClear();
    expect(await (await world.dispatch(request("/assets/index-abc.js")))?.text()).toBe("body of /assets/index-abc.js");
    world.fetch.mockResolvedValueOnce(ok("lazy chunk"));
    await world.dispatch(request("/assets/lazy-999.js"));
    expect(await (await world.dispatch(request("/assets/lazy-999.js")))?.text()).toBe("lazy chunk");
    expect(world.fetch).toHaveBeenCalledTimes(1);
  });

  test("server functions and API routes are never answered or cached by the worker", async () => {
    const world = installedScope();
    await world.install();
    const before = world.allCachedUrls();
    for (const req of [
      request("/_serverFn/getSnapshot?payload=x"),
      request("/_serverFn/revealPin", { method: "POST" }),
      request("/api/photos/1"),
      request("/api/auth/get-session"),
    ]) {
      expect(await world.dispatch(req), req.url).toBeNull();
    }
    expect(world.allCachedUrls()).toEqual(before);
    expect(world.allCachedUrls().some((u) => u.includes("/api/") || u.includes("/_serverFn/"))).toBe(false);
  });
});

describe("build step", () => {
  test("precacheList: bundle files plus public files as URL paths, no maps, no sw.js, sorted, deduplicated", () => {
    const list = precacheList(
      ["assets/index-a.js", "assets/index-a.js.map", "assets/styles-b.css", "assets/index-a.js"],
      ["manifest.webmanifest", "icons/icon.svg", "sw.js"]
    );
    expect(list).toEqual(["/assets/index-a.js", "/assets/styles-b.css", "/icons/icon.svg", "/manifest.webmanifest"]);
  });

  test("stampVersion replaces every placeholder with a stable 12-char hash of the code", () => {
    const first = stampVersion('a "__SW_VERSION__" b __SW_VERSION__');
    expect(first.version).toMatch(/^[0-9a-f]{12}$/);
    expect(first.code).toBe(`a "${first.version}" b ${first.version}`);
    expect(versionOf("other")).not.toBe(first.version);
  });

  test("the built sw.js, evaluated with the fake scope as self, precaches, serves the shell offline, and leaves data alone", async () => {
    const { code, version } = await buildServiceWorker({ shell: SHELL_URL, precache: config.precache });
    expect(code).not.toContain("__SW_VERSION__");
    expect(code).not.toMatch(/^\s*(import|export)\s/m);

    const world = fakeScope();
    world.fetch.mockImplementation(async (req) => ok(`body of ${new URL(keyOf(req)).pathname}`, "text/html"));
    new Function("self", code)(world.scope);
    await world.install();
    expect(world.cached(precacheName(version), "/")).toBeDefined();

    expect(await world.dispatch(request("/_serverFn/getSnapshot?payload=x"))).toBeNull();
    world.fetch.mockImplementation(offline);
    expect(await (await world.dispatch(request("/cards/abc", { mode: "navigate" })))?.text()).toBe("body of /");
  });
});
