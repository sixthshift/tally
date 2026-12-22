import type { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openDatabase } from "../../src/db/connection/open";
import { migrate } from "../../src/db/migrations/migrate";
import { authRepository } from "../../src/db/models/auth/repo";
import { redemption } from "../../src/server/auth/redeem";
import { announceSetup, prepareSetup } from "../../src/server/auth/setup";
import { useTempDataDir } from "../helpers/server";

const origin = new URL("https://tally.example.com");
const tokenOf = (url: string) => new URL(url).searchParams.get("token")!;
const FIXED = "e2e-setup-token-0123456789abcdefghij";

let db: Database;
beforeEach(() => {
  db = openDatabase(":memory:");
  migrate(db);
});

test("with no users, a setup link at the public origin", () => {
  const url = prepareSetup(db, { origin })!;
  expect(url).toMatch(/^https:\/\/tally\.example\.com\/setup\?token=[A-Za-z0-9_-]{43}$/);
  expect(redemption(db).check(tokenOf(url))).toEqual({ kind: "setup" });
});

test("a new link replaces the last unused one", () => {
  const first = tokenOf(prepareSetup(db, { origin })!);
  const second = tokenOf(prepareSetup(db, { origin })!);
  expect(redemption(db).check(first)).toBeNull();
  expect(redemption(db).check(second)).toEqual({ kind: "setup" });
});

test("no link once anyone has an account", () => {
  authRepository(db).createUser({ id: crypto.randomUUID(), name: "Ann" });
  expect(prepareSetup(db, { origin })).toBeNull();
});

test("TALLY_SETUP_TOKEN fixes the token, across restarts, and must be long", () => {
  expect(tokenOf(prepareSetup(db, { origin, fixedToken: FIXED })!)).toBe(FIXED);
  expect(tokenOf(prepareSetup(db, { origin, fixedToken: FIXED })!)).toBe(FIXED);
  expect(redemption(db).check(FIXED)).toEqual({ kind: "setup" });
  expect(() => prepareSetup(db, { origin, fixedToken: "short" })).toThrow(/at least 32/);
});

test("the setup link stores only its hash", () => {
  const token = tokenOf(prepareSetup(db, { origin })!);
  expect(JSON.stringify(db.query("SELECT * FROM invite").all())).not.toContain(token);
});

test("redeeming the setup token works once", () => {
  const token = tokenOf(prepareSetup(db, { origin })!);
  const links = redemption(db);
  const id = crypto.randomUUID();
  expect(links.register(token, { id, name: "Ann" })).toBe(id);
  expect(authRepository(db).getUser(id)).toMatchObject({ name: "Ann", isAdmin: true });
  expect(links.register(token, { id: crypto.randomUUID(), name: "Mallory" })).toBeNull();
  expect(authRepository(db).countUsers()).toBe(1);
});

test("device links: single use, dead after 15 minutes, and only for their owner", async () => {
  const { inviteRepository } = await import("../../src/db/models/invite/repo");
  const { hashToken, LINK_TTL_MS } = await import("../../src/server/auth/tokens");
  const ann = authRepository(db).createUser({ id: crypto.randomUUID(), name: "Ann" });
  const links = redemption(db);
  const make = (token: string, at: Date) =>
    inviteRepository(db).create({
      kind: "device",
      tokenHash: hashToken(token),
      expiresAt: new Date(at.getTime() + LINK_TTL_MS.device),
      userId: ann.id,
      createdBy: ann.id,
    });
  const now = new Date();

  make("expiring", now);
  expect(links.check("expiring", new Date(now.getTime() + 14 * 60_000))).toMatchObject({ kind: "device", userId: ann.id });
  expect(links.check("expiring", new Date(now.getTime() + 15 * 60_000 + 1))).toBeNull();

  make("someone-else", now);
  expect(links.register("someone-else", { id: crypto.randomUUID(), name: "Mallory" }, now)).toBeNull();

  make("once", now);
  expect(links.register("once", { id: ann.id, name: "Ann" }, now)).toBe(ann.id);
  expect(links.register("once", { id: ann.id, name: "Ann" }, now)).toBeNull();
});

test("an invite can't be used to make a second account for an existing person", async () => {
  const { inviteRepository } = await import("../../src/db/models/invite/repo");
  const { walletRepository } = await import("../../src/db/models/wallet/repo");
  const { hashToken } = await import("../../src/server/auth/tokens");
  const ann = authRepository(db).createUser({ id: crypto.randomUUID(), name: "Ann" });
  const wallet = walletRepository(db).create("Home", ann.id);
  inviteRepository(db).create({
    kind: "wallet",
    tokenHash: hashToken("invite"),
    expiresAt: new Date(Date.now() + 60_000),
    walletId: wallet.id,
    createdBy: ann.id,
  });
  expect(redemption(db).register("invite", { id: ann.id, name: "Ann again" })).toBeNull();
  expect(redemption(db).check("invite")).toMatchObject({ kind: "wallet" });
});

describeAnnounce();

function describeAnnounce() {
  const temp = useTempDataDir();
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  test("boot prints the setup link, but not during the build's prerender", () => {
    expect(temp.dir).toBeTruthy();
    announceSetup({ TSS_PRERENDERING: "true", TALLY_SETUP_TOKEN: FIXED });
    expect(log).not.toHaveBeenCalled();
    announceSetup({ TALLY_SETUP_TOKEN: FIXED });
    expect(log).toHaveBeenCalledOnce();
    expect(String(log.mock.calls[0]![0])).toContain(`http://localhost:9977/setup?token=${FIXED}`);
  });
}
