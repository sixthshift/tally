// Online-only calls fail fast offline (docs/spec.md §6, §9); the sync port
// reads what a server-function call threw; the network-state tracker.
import { afterEach, describe, expect, test, vi } from "vitest";
import { classifyTransportError, TransportError } from "../../src/client/sync/port";
import { createOnlineController } from "../../src/lib/useOnline";
import { HttpError, NotFoundError } from "../../src/server/core/errors";

const syncNow = vi.fn(async () => {});
vi.mock("../../src/client/data", () => ({ syncNow }));

const { OFFLINE_MESSAGE, OfflineError, online } = await import("../../src/client/online");

afterEach(() => {
  vi.unstubAllGlobals();
  syncNow.mockClear();
});

describe("online()", () => {
  test("offline, it throws OfflineError before trying", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    const call = vi.fn(async (input: { data: number }) => input.data * 2);
    const wrapped = online(call);
    await expect(wrapped({ data: 2 })).rejects.toBeInstanceOf(OfflineError);
    await expect(wrapped({ data: 2 })).rejects.toThrow(OFFLINE_MESSAGE);
    expect(call).not.toHaveBeenCalled();
    expect(syncNow).not.toHaveBeenCalled();
  });

  test("online, it calls through, then starts a sync so the copy picks the change up", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    const wrapped = online(async (input: { data: number }) => input.data * 2);
    await expect(wrapped({ data: 21 })).resolves.toBe(42);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  const failing = (error: Error) =>
    online(async () => {
      throw error;
    })();

  test("a call refused as not found is passed on, then one sync finds out what has gone", async () => {
    vi.stubGlobal("navigator", { onLine: true });
    await expect(failing(new NotFoundError())).rejects.toBeInstanceOf(NotFoundError);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["no answer", new TypeError("Failed to fetch")],
    ["not an owner", new HttpError(403, "Only a wallet owner can do that")],
    ["signed out", new HttpError(401, "Sign in to continue")],
  ])("any other failure is passed on, and doesn't sync: %s", async (_what, error) => {
    vi.stubGlobal("navigator", { onLine: true });
    await expect(failing(error)).rejects.toBe(error);
    expect(syncNow).not.toHaveBeenCalled();
  });
});

describe("classifyTransportError", () => {
  test("401s, however they arrive, are signed-out", () => {
    expect(classifyTransportError(new HttpError(401, "Sign in to continue"))).toBe("signed-out");
    expect(classifyTransportError(Object.assign(new Error("whatever"), { status: 401 }))).toBe("signed-out");
    // Start re-creates the error in the browser; the message survives even if the status doesn't.
    expect(classifyTransportError(new Error("Sign in to continue"))).toBe("signed-out");
    expect(classifyTransportError(new Response(null, { status: 401 }))).toBe("signed-out");
  });

  test("no response at all is a network failure; any other answer is the server's", () => {
    expect(classifyTransportError(new TypeError("Failed to fetch"))).toBe("network");
    expect(classifyTransportError(new Response("Forbidden", { status: 403 }))).toBe("server");
    expect(classifyTransportError(new HttpError(500, "boom"))).toBe("server");
    expect(classifyTransportError("weird")).toBe("server");
    expect(classifyTransportError(new TransportError("network"))).toBe("network");
  });
});

describe("createOnlineController", () => {
  test("reads the state on start and follows online and offline events", () => {
    const target = new EventTarget();
    const win = Object.assign(target, { navigator: { onLine: false } });
    const seen: boolean[] = [];
    const controller = createOnlineController(win, (value) => seen.push(value));
    controller.start();
    expect(controller.online()).toBe(false);
    win.navigator.onLine = true;
    target.dispatchEvent(new Event("online"));
    expect(seen).toEqual([false, true]);
    controller.stop();
    win.navigator.onLine = false;
    target.dispatchEvent(new Event("offline"));
    expect(controller.online()).toBe(true);
  });
});
