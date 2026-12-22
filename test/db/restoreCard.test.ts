// Migration 004 on a database people have been using: built at the schema
// before it, filled (deletes and moves included), then migrated.
import type { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { openDatabase } from "../../src/db/connection/open";
import { MIGRATIONS_DIR, migrate } from "../../src/db/migrations/migrate";

const BEFORE = Object.fromEntries(
  ["001_auth.sql", "002_cards.sql", "003_card_no_expiry.sql"].map((file) => [file, readFileSync(join(MIGRATIONS_DIR, file), "utf8")])
);
const AT = "2026-10-01T00:00:00.000Z";

let dir: string;
let db: Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tally-004-"));
  db = openDatabase(join(dir, "tally.db"));
  migrate(db, { sources: BEFORE });
  db.exec(`
    INSERT INTO user (id, name, email, created_at, updated_at) VALUES
      ('ann', 'Ann', 'ann@x.invalid', '${AT}', '${AT}'), ('bob', 'Bob', 'bob@x.invalid', '${AT}', '${AT}');
    INSERT INTO wallet (id, name, created_at) VALUES ('home', 'Home', '${AT}'), ('private', 'Private', '${AT}');
    INSERT INTO wallet_member (wallet_id, user_id, role, created_at) VALUES ('home', 'ann', 'owner', '${AT}'), ('home', 'bob', 'member', '${AT}'), ('private', 'ann', 'owner', '${AT}');
    INSERT INTO card (id, wallet_id, merchant, label, number_enc, number_last4, pin_enc, no_expiry, created_by, created_at, updated_at, deleted_at) VALUES
      ('live', 'home', 'Myer', 'From Mum', 'cipher', '7890', 'pin', 1, 'ann', '${AT}', '${AT}', NULL),
      ('moved', 'private', 'Coles', NULL, NULL, NULL, NULL, 0, 'ann', '${AT}', '${AT}', NULL),
      ('deleted', 'home', 'Hoyts', NULL, 'cipher2', '1111', 'pin2', 0, 'ann', '${AT}', '${AT}', '${AT}');
    INSERT INTO card_photo (id, card_id, side, content_type, created_at) VALUES ('front', 'deleted', 'front', 'image/jpeg', '${AT}');
    INSERT INTO entry (id, card_id, kind, amount_cents, ref_entry_id, occurred_at, created_by, received_at) VALUES
      ('check', 'deleted', 'check', 5000, NULL, '${AT}', 'ann', '${AT}'),
      ('spend', 'deleted', 'spend', 1240, NULL, '${AT}', 'bob', '${AT}');
    INSERT INTO audit (id, user_id, action, card_id, at) VALUES
      ('z-reveal', 'ann', 'reveal_pin', 'live', '${AT}'),
      ('refused', 'bob', 'reveal_pin_refused', 'live', '${AT}'),
      ('move', 'ann', 'move_card', 'moved', '${AT}'),
      ('delete', 'bob', 'delete_card', 'deleted', '${AT}');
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
const auditIndexes = () => db.query("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'audit' AND sql IS NOT NULL ORDER BY name").all();

test("every row survives in its order, deletes and moves included, and both indexes stay", () => {
  const before = contents();
  const indexes = auditIndexes();
  expect(indexes).toHaveLength(2);
  expect(migrate(db).map((m) => m.file)).toEqual(["004_restore_card.sql"]);
  expect(contents()).toEqual({ ...before, audit: before.audit!.map((row) => ({ ...row, from_wallet_id: null, card_name: null })) });
  expect(auditIndexes()).toEqual(indexes);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  expect(db.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  expect(migrate(db)).toEqual([]);
});

test("a restore can be recorded, a move can say where from, and nothing else can", () => {
  migrate(db);
  const insert = (id: string, action: string, from: string | null, name: string | null) =>
    db
      .query("INSERT INTO audit (id, user_id, action, card_id, at, from_wallet_id, card_name) VALUES (?, 'ann', ?, 'live', ?, ?, ?)")
      .run(id, action, AT, from, name);
  insert("a", "restore_card", null, null);
  insert("b", "move_card", "home", "Myer (From Mum)");
  expect(() => insert("c", "erase_card", null, null)).toThrow(/CHECK/);
  expect(() => insert("d", "delete_card", "home", "Myer")).toThrow(/CHECK/);
  expect(() => insert("e", "move_card", "home", null)).toThrow(/CHECK/);
  expect(() => insert("f", "move_card", "nowhere", "Myer")).toThrow(/FOREIGN KEY/);
});
