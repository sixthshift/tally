// /api/auth/*: only the endpoints Tally uses answer, and Better Auth's limiter is on.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { isAllowedAuthRequest } from "../../src/routes/api/auth";
import { clientIp, trustedProxy } from "../../src/server/auth/clientIp";
import { getDb } from "../../src/server/core/db";
import { getSnapshot } from "../../src/server/fns/snapshot";
import { personWithPasskey } from "../helpers/people";
import { callServerFn, useTempDataDir } from "../helpers/server";
import { authRequest, CookieJar, signInWithPasskey } from "../helpers/webauthn";

useTempDataDir();

test("every sign-up and sign-in path but passkeys is switched off", async () => {
  const jar = new CookieJar();
  for (const path of [
    "/sign-up/email",
    "/sign-in/email",
    "/sign-in/social",
    "/sign-in/anonymous",
    "/request-password-reset",
    "/delete-user",
    "/link-social",
    "/change-email",
  ]) {
    expect((await authRequest(jar, "POST", path, { body: { email: "a@b.c", password: "password123", name: "A" } })).status, path).toBe(404);
  }
  expect((await authRequest(jar, "GET", "/get-session")).status).toBe(200);
  expect(isAllowedAuthRequest("GET", "/api/auth/passkey/generate-authenticate-options")).toBe(true);
  expect(isAllowedAuthRequest("POST", "/api/auth/passkey/generate-authenticate-options")).toBe(false);
  expect(isAllowedAuthRequest("GET", "/api/authx/get-session")).toBe(false);
});

test("the rate limiter is on, and stores its counts in SQLite", async () => {
  const jar = new CookieJar();
  const statuses: number[] = [];
  for (let i = 0; i < 21; i++) statuses.push((await authRequest(jar, "GET", "/passkey/generate-authenticate-options")).status);
  expect(statuses.slice(0, 20).every((s) => s === 200)).toBe(true);
  expect(statuses[20]).toBe(429);
  expect(getDb().query<{ n: number }, []>("SELECT count(*) AS n FROM rate_limit").get()!.n).toBeGreaterThan(0);
});

describe("the session cookie, which every tab shares", () => {
  const SESSION = /session_token=/;
  const sessionCookies = (response: Response) => response.headers.getSetCookie().filter((cookie) => SESSION.test(cookie));

  test("signing out ends the session at once, and no answer to its dead cookie clears a cookie", async () => {
    const { cookie } = await personWithPasskey("Ann");
    const headers = { cookie };
    const signedOut = await authRequest(new CookieJar(), "POST", "/sign-out", { headers, body: {} });
    expect(signedOut).toMatchObject({ status: 200, body: { success: true } });
    expect(signedOut.response.headers.getSetCookie()).toEqual([]);

    const check = await authRequest(new CookieJar(), "GET", "/get-session", { headers });
    expect(check.body).toBeNull();
    expect(check.response.headers.getSetCookie()).toEqual([]);
    await expect(callServerFn(getSnapshot, undefined, headers)).rejects.toMatchObject({ status: 401 });

    // Asking to sign in looks at the session too. Its own cookie, for the challenge, still gets through.
    const options = await authRequest(new CookieJar(), "GET", OPTIONS, { headers });
    expect(sessionCookies(options.response)).toEqual([]);
    expect(options.response.headers.getSetCookie()).toHaveLength(1);
  });

  test("someone else can sign in over a dead cookie", async () => {
    const [ann, bob] = [await personWithPasskey("Ann"), await personWithPasskey("Bob")];
    const jar = new CookieJar();
    await signInWithPasskey(jar, ann.authenticator);
    const dead = jar.header();
    await authRequest(jar, "POST", "/sign-out", { body: {} });
    expect(jar.header()).toBe(dead);

    const signedIn = await signInWithPasskey(jar, bob.authenticator);
    expect(sessionCookies(signedIn.response)).toEqual([expect.stringMatching(/Max-Age=2592000;.*HttpOnly; SameSite=Lax/)]);
    expect((await authRequest(jar, "GET", "/get-session")).body.user.name).toBe("Bob");
  });

  test("a live session a day old is still renewed, with the cookie's own settings", async () => {
    const { cookie } = await personWithPasskey("Ann");
    const check = () => authRequest(new CookieJar(), "GET", "/get-session", { headers: { cookie } });
    expect(sessionCookies((await check()).response)).toEqual([]);
    getDb().run("UPDATE session SET expires_at = ?", [new Date(Date.now() + 28 * 24 * 60 * 60 * 1000).toISOString()]);
    expect(sessionCookies((await check()).response)).toEqual([expect.stringMatching(/Max-Age=2592000;.*HttpOnly; SameSite=Lax/)]);
  });
});

const OPTIONS = "/passkey/generate-authenticate-options";
const LIMIT = 20;

/** `n` requests for sign-in options; the statuses. */
async function burst(n: number, from: (i: number) => { peer?: string; headers?: Record<string, string> }): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < n; i++) statuses.push((await authRequest(new CookieJar(), "GET", OPTIONS, from(i))).status);
  return statuses;
}

describe("the limiter's client address (s4)", () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.TALLY_TRUSTED_PROXY;
    delete process.env.TALLY_TRUSTED_PROXY;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.TALLY_TRUSTED_PROXY;
    else process.env.TALLY_TRUSTED_PROXY = previous;
  });

  test("with no trusted proxy, a client rotating X-Forwarded-For is still one client", async () => {
    const statuses = await burst(LIMIT + 1, (i) => ({ peer: "198.51.100.9", headers: { "x-forwarded-for": `198.51.100.${i}` } }));
    expect(statuses.at(-1)).toBe(429);
  });

  test("with no trusted proxy, a client can't push someone else into its bucket by naming their address", async () => {
    await burst(LIMIT + 1, () => ({ peer: "198.51.100.9", headers: { "x-forwarded-for": "203.0.113.7" } }));
    expect(await burst(1, () => ({ peer: "203.0.113.7" }))).toEqual([200]);
  });

  test("requests with no X-Forwarded-For are counted per peer, not in one shared bucket", async () => {
    await burst(LIMIT + 1, () => ({ peer: "198.51.100.9" }));
    expect(await burst(1, () => ({ peer: "198.51.100.10" }))).toEqual([200]);
  });

  test("from the trusted proxy, the address it forwards is the client", async () => {
    process.env.TALLY_TRUSTED_PROXY = "10.0.0.0/8";
    const proxy = "10.0.0.2";
    const statuses = await burst(LIMIT + 1, () => ({ peer: proxy, headers: { "x-forwarded-for": "203.0.113.1" } }));
    expect(statuses.at(-1)).toBe(429);
    expect(await burst(1, () => ({ peer: proxy, headers: { "x-forwarded-for": "203.0.113.2" } }))).toEqual([200]);
    // A client-supplied address left of the proxy's own is ignored: the rightmost one counts.
    expect(await burst(1, () => ({ peer: proxy, headers: { "x-forwarded-for": "198.51.100.1, 203.0.113.1" } }))).toEqual([429]);
  });

  test("from the trusted proxy with no usable X-Forwarded-For, the proxy's own address counts", async () => {
    process.env.TALLY_TRUSTED_PROXY = "10.0.0.2";
    await burst(LIMIT + 1, () => ({ peer: "::ffff:10.0.0.2", headers: { "x-forwarded-for": "not-an-ip" } }));
    expect(await burst(1, () => ({ peer: "10.0.0.2" }))).toEqual([429]);
    expect(await burst(1, () => ({ peer: "10.0.0.2", headers: { "x-forwarded-for": "203.0.113.5" } }))).toEqual([200]);
  });

  test("a client can't set the address header Tally hands Better Auth", async () => {
    await burst(LIMIT + 1, (i) => ({ peer: "198.51.100.9", headers: { "x-tally-client-ip": `192.0.2.${i}` } }));
    expect(await burst(1, () => ({ peer: "198.51.100.9", headers: { "x-tally-client-ip": "192.0.2.200" } }))).toEqual([429]);
  });
});

describe("clientIp and trustedProxy", () => {
  test.each<[string, string | undefined, string | null, string | undefined, string | undefined]>([
    ["no proxy: the peer", "203.0.113.1", "1.1.1.1", undefined, "203.0.113.1"],
    ["no proxy: a mapped IPv4 peer, plain", "::ffff:203.0.113.1", null, undefined, "203.0.113.1"],
    ["untrusted peer: its own address", "203.0.113.1", "1.1.1.1", "10.0.0.1", "203.0.113.1"],
    ["trusted peer: the forwarded address", "10.0.0.1", "203.0.113.9", "10.0.0.1", "203.0.113.9"],
    ["trusted peer: the rightmost forwarded address", "10.0.0.1", "6.6.6.6, 203.0.113.9", "10.0.0.0/24", "203.0.113.9"],
    ["trusted peer, no header: the peer", "10.0.0.1", null, "10.0.0.1", "10.0.0.1"],
    ["trusted peer, junk header: the peer", "10.0.0.1", "nonsense", "10.0.0.1", "10.0.0.1"],
    ["IPv6 proxy range", "fd00::5", "2001:db8::1", "fd00::/8", "2001:db8::1"],
    ["no peer at all", undefined, "203.0.113.9", "10.0.0.1", undefined],
  ])("%s", (_name, peer, xff, proxy, expected) => {
    expect(clientIp(peer, xff, trustedProxy(proxy))).toBe(expected);
  });

  test("a malformed TALLY_TRUSTED_PROXY fails loudly", () => {
    for (const bad of ["caddy", "10.0.0.0/33", "10.0.0.1/8/1", "::1/129", "10.0.0/8"]) expect(() => trustedProxy(bad), bad).toThrow(/TALLY_TRUSTED_PROXY/);
    expect(trustedProxy("  ")).toBeNull();
    expect(() => trustedProxy("127.0.0.1, caddy")).toThrow(/TALLY_TRUSTED_PROXY/);
  });

  test("several proxies, comma-separated, across both families", () => {
    const proxies = trustedProxy("127.0.0.1, ::1");
    expect(clientIp("127.0.0.1", "203.0.113.1", proxies)).toBe("203.0.113.1");
    expect(clientIp("::1", "203.0.113.2", proxies)).toBe("203.0.113.2");
    expect(clientIp("10.0.0.9", "203.0.113.3", proxies)).toBe("10.0.0.9");
  });
});
