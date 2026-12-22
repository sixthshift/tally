// Migration 003 on a database people have been using: built at the schema
// before it, filled, then migrated. Every row must come through as it was.
import type { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openDatabase } from "../../src/db/connection/open";
import { MIGRATIONS_DIR, migrate } from "../../src/db/migrations/migrate";

const read = (files: string[]) => Object.fromEntries(files.map((file) => [file, readFileSync(join(MIGRATIONS_DIR, file), "utf8")]));
const BEFORE = read(["001_auth.sql", "002_cards.sql"]);
// This migration alone; a later one has a test of its own.
const UP_TO_003 = { ...BEFORE, ...read(["003_card_no_expiry.sql"]) };
const AT = "2026-10-01T00:00:00.000Z";

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tally-003-"));
  db = openDatabase(join(dir, "tally.db"));
  migrate(db, { sources: BEFORE });
  db.exec(`
    INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('ann', 'Ann', 'ann@x.invalid', '${AT}', '${AT}');
    INSERT INTO wallet (id, name, created_at) VALUES ('home', 'Home', '${AT}');
    INSERT INTO wallet_member (wallet_id, user_id, role, created_at) VALUES ('home', 'ann', 'owner', '${AT}');
    INSERT INTO card (id, wallet_id, merchant, label, number_enc, number_last4, pin_enc, expires_on, notes, archived_at, created_by, created_at, updated_at, deleted_at) VALUES
      ('dated', 'home', 'Myer', 'From Mum', 'cipher', '7890', 'pin', '2027-03-12', 'note', NULL, 'ann', '${AT}', '${AT}', NULL),
      ('undated', 'home', 'Coles', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'ann', '${AT}', '${AT}', NULL),
      ('archived', 'home', 'Kmart', NULL, NULL, NULL, NULL, NULL, NULL, '${AT}', 'ann', '${AT}', '${AT}', NULL),
      ('deleted', 'home', 'Hoyts', NULL, NULL, NULL, NULL, '2020-01-01', NULL, NULL, 'ann', '${AT}', '${AT}', '${AT}');
    INSERT INTO card_photo (id, card_id, side, content_type, created_at) VALUES ('front', 'dated', 'front', 'image/jpeg', '${AT}');
    INSERT INTO entry (id, card_id, kind, amount_cents, ref_entry_id, occurred_at, created_by, received_at) VALUES
      ('check', 'dated', 'check', 5000, NULL, '${AT}', 'ann', '${AT}'),
      ('spend', 'dated', 'spend', 1240, NULL, '${AT}', 'ann', '${AT}'),
      ('void', 'dated', 'void', 0, 'spend', '${AT}', 'ann', '${AT}');
    INSERT INTO audit (id, user_id, action, card_id, at) VALUES ('audit', 'ann', 'reveal_pin', 'dated', '${AT}');
  `);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const contents = () =>
  Object.fromEntries(
    ["user", "wallet", "wallet_member", "card", "card_photo", "entry", "audit"].map((table) => [
      table,
      db.query<Record<string, unknown>, []>(`SELECT * FROM ${table} ORDER BY rowid`).all(),
    ])
  );

test("every row survives; a card with a date keeps it, and no card is given a 'no expiry' nobody chose", () => {
  const before = contents();
  expect(before.card).toHaveLength(4);
  expect(migrate(db, { sources: UP_TO_003 }).map((m) => m.file)).toEqual(["003_card_no_expiry.sql"]);
  expect(contents()).toEqual({ ...before, card: before.card!.map((row) => ({ ...row, no_expiry: 0 })) });
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  expect(migrate(db, { sources: UP_TO_003 })).toEqual([]);
});

test("the database refuses a card with both a date and no expiry", () => {
  migrate(db);
  expect(() => db.exec("UPDATE card SET no_expiry = 1 WHERE id = 'dated'")).toThrow(/CHECK/);
  db.exec("UPDATE card SET no_expiry = 1 WHERE id = 'undated'");
  expect(() => db.exec("UPDATE card SET expires_on = '2027-01-01' WHERE id = 'undated'")).toThrow(/CHECK/);
});
