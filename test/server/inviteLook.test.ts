// What an invite link gives away before anyone joins (docs/spec.md §7.1, §8):
// two names while it is live, and one answer for every other link.
import { inspect } from "node:util";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import walletRepo from "../../src/db/models/wallet/repo";
import { DEAD_LINK, REDEEM_HEADER } from "../../src/domain/auth";
import { handleInviteLook, LOOK_LIMIT } from "../../src/routes/api/invite";
import { hashToken, newToken } from "../../src/server/auth/tokens";
import { getDb } from "../../src/server/core/db";
import { acceptInvite } from "../../src/server/fns/invites";
import { type Person, person } from "../helpers/people";
import { asUser, useTempDataDir } from "../helpers/server";
import { CookieJar, ORIGIN, registerThroughLink, SoftAuthenticator } from "../helpers/webauthn";

useTempDataDir();
beforeEach(() => vi.stubEnv("TALLY_TRUSTED_PROXY", ""));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let peers = 0;
/** A look from an address of its own, unless `peer` says whose. */
function look(token: string | undefined, { peer = `198.51.100.${++peers}`, headers = {} }: { peer?: string | null; headers?: Record<string, string> } = {}) {
  const request = new Request(`${ORIGIN}/api/invite`, {
    method: "POST",
    headers: { origin: ORIGIN, ...(token === undefined ? {} : { [REDEEM_HEADER]: token }), ...headers },
  });
  if (peer !== null) Object.defineProperty(request, "ip", { value: peer });
  return handleInviteLook(request);
}

/** Everything a caller can tell an answer by. */
async function whole(response: Response) {
  return { status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() };
}

function invite(by: Person, expiresInMs = 60_000): string {
  const token = newToken();
  inviteRepo.create({ kind: "wallet", tokenHash: hashToken(token), expiresAt: new Date(Date.now() + expiresInMs), walletId: by.walletId, createdBy: by.id });
  return token;
}

test("a live link gives the inviter's and the wallet's names and no other field, uncached, and stays unused however often it's looked at", async () => {
  const ann = await person("Ann", { walletName: "Household" });
  const token = invite(ann);
  const before = getDb().query("SELECT * FROM invite").all();
  for (let i = 0; i < 3; i++) {
    const response = look(token);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.json()).toEqual({ inviterName: "Ann", walletName: "Household" });
  }
  expect(getDb().query("SELECT * FROM invite").all()).toEqual(before);
  expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Bob")).status).toBe(200);
});

test("names come back exactly as typed: the page shows them as text", async () => {
  const wallet = `<img src=x onerror="alert(1)">`;
  const ann = await person("Ann\u202e & <b>Co</b>", { walletName: wallet });
  const response = look(invite(ann));
  expect(response.headers.get("content-type")).toMatch(/^application\/json/);
  expect(await response.json()).toEqual({ inviterName: "Ann\u202e & <b>Co</b>", walletName: wallet });
});

test("every dead link gets the same answer as a made-up one, with no names", async () => {
  const ann = await person("Ann", { walletName: "Household" });
  const bob = await person("Bob");
  const used = invite(ann);
  await asUser(bob.cookie)(acceptInvite, { token: used });
  const revoked = invite(ann);
  inviteRepo.expire(inviteRepo.redeemable(hashToken(revoked))!.id);
  const demotedMaker = await person("Mo");
  const demoted = invite(demotedMaker);
  walletRepo.addMember(demotedMaker.walletId, ann.id, "owner");
  walletRepo.setRole(demotedMaker.walletId, demotedMaker.id, "member");
  const removedMaker = await person("Ro");
  const removed = invite(removedMaker);
  walletRepo.removeMember(removedMaker.walletId, removedMaker.id);
  const gone = await person("Go");
  const walletDeleted = invite(gone);
  walletRepo.softDelete(gone.walletId);
  const [device, setup] = [newToken(), newToken()];
  const expiresAt = new Date(Date.now() + 60_000);
  inviteRepo.create({ kind: "device", tokenHash: hashToken(device), expiresAt, userId: ann.id, createdBy: ann.id });
  inviteRepo.create({ kind: "setup", tokenHash: hashToken(setup), expiresAt });

  const madeUp = await whole(look(newToken()));
  expect(madeUp).toMatchObject({ status: 404, body: JSON.stringify({ message: DEAD_LINK }) });
  const dead = {
    used,
    revoked,
    demoted,
    removed,
    walletDeleted,
    device,
    setup,
    expired: invite(ann, -1),
    empty: "",
    missing: undefined,
    huge: "x".repeat(8000),
  };
  for (const [kind, token] of Object.entries(dead)) expect(await whole(look(token)), kind).toEqual(madeUp);
});

test("a setup link is dead here even while it is live for setting up", async () => {
  const setup = newToken();
  inviteRepo.create({ kind: "setup", tokenHash: hashToken(setup), expiresAt: new Date(Date.now() + 60_000) });
  expect(authRepo.countUsers()).toBe(0);
  expect(look(setup).status).toBe(404);
});

test("the 11th look in a minute from one address is refused, live link or not, and joining from there still works", async () => {
  const token = invite(await person("Ann"));
  const peer = "203.0.113.5";
  for (let i = 0; i < LOOK_LIMIT.max; i++) expect(look(i % 2 ? token : "guess", { peer }).status).not.toBe(429);
  const [live, dead] = [await whole(look(token, { peer })), await whole(look("guess", { peer }))];
  expect(live.status).toBe(429);
  expect(dead).toEqual(live);
  expect(look(token).status).toBe(200);
  const joined = await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token, "Bob");
  expect(joined.status).toBe(200);
});

test("a new allowance can't be had with a forged X-Forwarded-For, another address in the same IPv6 network, or no address", async () => {
  const last = (from: (i: number) => Parameters<typeof look>[1]) => {
    let status = 0;
    for (let i = 0; i <= LOOK_LIMIT.max; i++) status = look("guess", from(i)).status;
    return status;
  };
  expect(last((i) => ({ peer: "203.0.113.6", headers: { "x-forwarded-for": `203.0.113.${100 + i}`, "x-tally-client-ip": `203.0.113.${100 + i}` } }))).toBe(429);
  expect(last((i) => ({ peer: `2001:db8:1:2::${i + 1}` }))).toBe(429);
  expect(look("guess", { peer: "2001:db8:1:3::1" }).status).toBe(404);
  expect(last(() => ({ peer: null }))).toBe(429);
  // Behind the trusted proxy, each address it forwards has its own.
  vi.stubEnv("TALLY_TRUSTED_PROXY", "10.0.0.2");
  expect(last((i) => ({ peer: "10.0.0.2", headers: { "x-forwarded-for": `192.0.2.${i}` } }))).toBe(404);
});

test("no log line holds the token or either name, whatever the answer", async () => {
  const lines: string[] = [];
  for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(args.map((a) => inspect(a, { depth: 10 })).join(" ")));
  }
  const token = invite(await person("Annabel-Secret", { walletName: "Wallet-Secret" }));
  const peer = "203.0.113.7";
  for (let i = 0; i <= LOOK_LIMIT.max; i++) look(token, { peer });
  look(`${token}x`);
  // A database that fails: what reaches the server's own log is the error.
  getDb().exec("ALTER TABLE invite RENAME TO invite_gone");
  try {
    look(token);
    expect.unreachable();
  } catch (error) {
    console.error(error);
  }
  expect(lines.length).toBeGreaterThan(0);
  for (const secret of [token, "Annabel-Secret", "Wallet-Secret"]) expect(lines.join("\n")).not.toContain(secret);
});
