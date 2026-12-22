import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { closeDb, getDb } from "../../src/server/core/db";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tally-db-"));
  process.env.DATA_DIR = dir;
});

afterEach(() => {
  closeDb();
  delete process.env.DATA_DIR;
  rmSync(dir, { recursive: true, force: true });
});

test("the database opens in DATA_DIR with the migration table", () => {
  const db = getDb();
  const tables = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  expect(tables.map((t) => t.name)).toContain("migration");
});
