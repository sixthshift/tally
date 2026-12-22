// `device-link` (docs/spec.md §3.7, §7.6): a sign-in link for the admin, made
// by a second process beside the running server.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import authRepo from "../../src/db/models/auth/repo";
import inviteRepo from "../../src/db/models/invite/repo";
import { hashToken } from "../../src/server/auth/tokens";
import { getDb } from "../../src/server/core/db";
import { TEST_KEY, useBuiltCli } from "../helpers/cli";
import { person } from "../helpers/people";
import { useTempDataDir } from "../helpers/server";
import { CookieJar, ORIGIN, registerThroughLink, SoftAuthenticator } from "../helpers/webauthn";

const cli = useBuiltCli();
const data = useTempDataDir();
beforeEach(() => {
  process.env.TALLY_SECRET_KEY = TEST_KEY;
});
afterEach(() => {
  delete process.env.TALLY_SECRET_KEY;
});

const env = (overrides: Record<string, string> = {}) => ({ DATA_DIR: data.dir, TALLY_SECRET_KEY: TEST_KEY, TALLY_PUBLIC_URL: ORIGIN, ...overrides });
const countInvites = () => getDb().query<{ n: number }, []>("SELECT count(*) AS n FROM invite").get()!.n;
const tokenIn = (output: string) => /http:\/\/localhost:9977\/link\/([A-Za-z0-9_-]{43})\s/.exec(output)?.[1];

test("the link names the admin, signs a new device in as them, once, within 15 minutes", async () => {
  const admin = await person("Ann", { isAdmin: true });
  await person("Bob");
  const before = Date.now();
  const result = await cli.run(["device-link"], env());
  expect(result.stderr).toBe("");
  expect(result.code).toBe(0);
  const out = result.stdout.toString();
  expect(out).toContain("Ann");
  expect(out).not.toContain("Bob");
  expect(out).toMatch(/15 minutes/);

  const token = tokenIn(out)!;
  // Only the hash is kept, and it is never shown.
  const stored = getDb().query<{ token_hash: string; expires_at: string }, []>("SELECT token_hash, expires_at FROM invite").all();
  expect(stored.map((row) => row.token_hash)).toEqual([hashToken(token)]);
  expect(out).not.toContain(hashToken(token));
  const life = Date.parse(stored[0]!.expires_at) - before;
  expect(life).toBeGreaterThanOrEqual(15 * 60_000);
  expect(life).toBeLessThan(15 * 60_000 + 30_000);
  expect(inviteRepo.redeemable(hashToken(token), new Date(before + 16 * 60_000))).toBeNull();

  expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token)).status).toBe(200);
  expect(authRepo.passkeysOf(admin.id)).toHaveLength(1);
  expect((await registerThroughLink(new CookieJar(), new SoftAuthenticator(), token)).status).toBe(404);
});

test("an unused link dies with the admin's other sessions", async () => {
  const admin = await person("Ann", { isAdmin: true });
  const token = tokenIn((await cli.run(["device-link"], env())).stdout.toString())!;
  expect(inviteRepo.redeemable(hashToken(token))).not.toBeNull();
  authRepo.endOtherSessions(admin.id, "none");
  expect(inviteRepo.redeemable(hashToken(token))).toBeNull();
});

test("with no users it makes nothing and points to the setup link", async () => {
  getDb();
  const result = await cli.run(["device-link"], env());
  expect(result.code).toBe(1);
  expect(result.stdout.length).toBe(0);
  expect(result.stderr).toContain("setup link");
  expect(countInvites()).toBe(0);
});

test("with users but no admin it makes nothing", async () => {
  await person("Bob");
  const result = await cli.run(["device-link"], env());
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("no admin");
  expect(countInvites()).toBe(0);
});

test("takes no name: anything after the command is refused", async () => {
  await person("Ann", { isAdmin: true });
  const result = await cli.run(["device-link", "Bob"], env());
  expect(result.code).toBe(1);
  expect(countInvites()).toBe(0);
});

test("without TALLY_PUBLIC_URL it refuses, rather than print a localhost link", async () => {
  await person("Ann", { isAdmin: true });
  const result = await cli.run(["device-link"], env({ TALLY_PUBLIC_URL: "" }));
  expect(result.code).toBe(1);
  expect(result.stdout.length).toBe(0);
  expect(result.stderr).toContain("TALLY_PUBLIC_URL is not set");
  expect(countInvites()).toBe(0);
});

test("with no database it says so and makes no files", async () => {
  const nowhere = join(data.dir, "nowhere");
  const result = await cli.run(["device-link"], env({ DATA_DIR: nowhere }));
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("There is no Tally database");
  expect(existsSync(nowhere)).toBe(false);
  expect(readdirSync(data.dir)).toEqual([]);
});
