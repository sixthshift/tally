import type { Database } from "bun:sqlite";
import { beforeEach, expect, test } from "vitest";
import { openDatabase } from "../../src/db/connection/open";
import { migrate } from "../../src/db/migrations/migrate";
import { type AuthRepository, authRepository, placeholderEmail } from "../../src/db/models/auth/repo";
import { inviteRepository } from "../../src/db/models/invite/repo";
import { walletRepository } from "../../src/db/models/wallet/repo";

let db: Database;
let repo: AuthRepository;
beforeEach(() => {
  db = openDatabase(":memory:");
  migrate(db);
  repo = authRepository(db);
});

test("users: created with an .invalid placeholder email and ISO timestamps", () => {
  const id = crypto.randomUUID();
  const ann = repo.createUser({ id, name: "Ann", isAdmin: true }, new Date("2027-03-12T01:02:03.000Z"));
  expect(ann).toEqual({ id, name: "Ann", isAdmin: true, createdAt: "2027-03-12T01:02:03.000Z" });
  expect(db.query("SELECT email, is_admin, created_at FROM user").get()).toEqual({
    email: placeholderEmail(id),
    is_admin: 1,
    created_at: "2027-03-12T01:02:03.000Z",
  });
  expect(repo.countUsers()).toBe(1);
  expect(repo.getUser(crypto.randomUUID())).toBeNull();
});

test("rate limit: max hits per window, then a fresh window after a quiet one", () => {
  const rule = { windowMs: 1000, max: 3 };
  const t = 1_000_000;
  expect([repo.hitRateLimit("tally:k", rule, t), repo.hitRateLimit("tally:k", rule, t + 1), repo.hitRateLimit("tally:k", rule, t + 2)]).toEqual([
    true,
    true,
    true,
  ]);
  expect(repo.hitRateLimit("tally:k", rule, t + 3)).toBe(false);
  expect(repo.hitRateLimit("tally:other", rule, t + 3)).toBe(true);
  expect(repo.hitRateLimit("tally:k", rule, t + 1003)).toBe(true);
});

test("invites: hash-only, single use, revocable, expiring", () => {
  const ann = repo.createUser({ id: crypto.randomUUID(), name: "Ann" });
  const wallets = walletRepository(db);
  const invites = inviteRepository(db);
  const wallet = wallets.create("Home", ann.id);
  const now = new Date("2027-01-01T00:00:00.000Z");
  const later = new Date("2027-01-01T01:00:00.000Z");
  const row = invites.create({ kind: "wallet", tokenHash: "h1", expiresAt: later, walletId: wallet.id, createdBy: ann.id });
  expect(invites.redeemable("h1", now)?.id).toBe(row.id);
  expect(invites.redeemable("h1", later)).toBeNull();
  expect(invites.outstandingFor(wallet.id, now)).toHaveLength(1);
  expect(invites.markUsed(row.id, ann.id, now)).toBe(true);
  expect(invites.markUsed(row.id, ann.id, now)).toBe(false);
  expect(invites.redeemable("h1", now)).toBeNull();

  const revoked = invites.create({ kind: "wallet", tokenHash: "h2", expiresAt: later, walletId: wallet.id, createdBy: ann.id });
  expect(invites.expire(revoked.id, now)).toBe(true);
  expect(invites.redeemable("h2", now)).toBeNull();
  expect(invites.expire(revoked.id, now)).toBe(false);
});

test("invites: the kind decides which target column is set", () => {
  const ann = repo.createUser({ id: crypto.randomUUID(), name: "Ann" });
  expect(() =>
    db.run("INSERT INTO invite (id, kind, token_hash, user_id, expires_at) VALUES (?, 'wallet', 'h', ?, '2030-01-01T00:00:00.000Z')", [
      crypto.randomUUID(),
      ann.id,
    ])
  ).toThrow(/CHECK/);
});

test("wallets: membership, roles, soft delete", () => {
  const ann = repo.createUser({ id: crypto.randomUUID(), name: "Ann" });
  const bob = repo.createUser({ id: crypto.randomUUID(), name: "Bob" });
  const wallets = walletRepository(db);
  const home = wallets.create("Home", ann.id);
  expect(wallets.roleOf(home.id, ann.id)).toBe("owner");
  expect(wallets.addMember(home.id, bob.id, "member")).toBe(true);
  expect(wallets.addMember(home.id, bob.id, "owner")).toBe(false);
  expect(wallets.members(home.id).map((m) => [m.name, m.role])).toEqual([
    ["Ann", "owner"],
    ["Bob", "member"],
  ]);
  expect(wallets.ownerCount(home.id)).toBe(1);
  expect(wallets.listFor(bob.id)).toEqual([{ id: home.id, name: "Home", role: "member", createdAt: home.createdAt, members: wallets.members(home.id) }]);
  expect(wallets.softDelete(home.id)).toBe(true);
  expect(wallets.roleOf(home.id, ann.id)).toBeNull();
  expect(wallets.walletIdsOf(ann.id)).toEqual([]);
  expect(wallets.rename(home.id, "Back")).toBe(false);
  expect(() => db.run("UPDATE wallet_member SET role = 'admin'")).toThrow(/CHECK/);
});
