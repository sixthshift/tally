// The guard that makes the per-domain schema.ts files trustworthy.
// Migrations build the database; the schema files are the mirror
// the repositories and Better Auth's adapter compile against, and nothing in
// Drizzle checks that the two agree. So this migrates a real database and
// compares it with the declared schema, column by column.
import type { Database } from "bun:sqlite";
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { beforeAll, expect, test } from "vitest";
import { openDatabase } from "../../src/db/connection/open";
import { migrate } from "../../src/db/migrations/migrate";

type ColumnInfo = { name: string; type: string; notnull: 0 | 1; pk: number };

let db: Database;
beforeAll(() => {
  db = openDatabase(":memory:");
  migrate(db);
});

const modules = import.meta.glob<Record<string, unknown>>("../../src/db/models/**/schema.ts", { eager: true });
const declared = Object.values(modules)
  .flatMap((module) => Object.values(module))
  .filter((value): value is SQLiteTable => is(value, SQLiteTable));
const declaredByName = new Map(declared.map((t) => [getTableConfig(t).name, t]));

test("declares every table the migrations create, and no others", () => {
  const actual = db
    .query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'migration'")
    .all()
    .map((r) => r.name)
    .sort();
  expect([...declaredByName.keys()].sort()).toEqual(actual);
});

test.each([...declaredByName.keys()].sort())("%s columns match the migrated table", (name) => {
  const config = getTableConfig(declaredByName.get(name)!);
  const actual = db.query<ColumnInfo, []>(`PRAGMA table_info(${name})`).all();
  expect(config.columns.map((c) => c.name)).toEqual(actual.map((c) => c.name));
  const actualByName = new Map(actual.map((c) => [c.name, c]));
  for (const column of config.columns) {
    const real = actualByName.get(column.name)!;
    expect(real.type.toLowerCase(), `${name}.${column.name} type`).toBe(column.getSQLType());
    // A TEXT PRIMARY KEY is nullable to SQLite; Drizzle models every key as not-null. Keys are compared below.
    if (real.pk === 0) expect(real.notnull === 1, `${name}.${column.name} NOT NULL`).toBe(column.notNull);
  }
  const declaredPk = new Set([
    ...config.columns.filter((c) => c.primary).map((c) => c.name),
    ...config.primaryKeys.flatMap((pk) => pk.columns.map((c) => c.name)),
  ]);
  expect(declaredPk, `${name} primary key`).toEqual(new Set(actual.filter((c) => c.pk > 0).map((c) => c.name)));
});
