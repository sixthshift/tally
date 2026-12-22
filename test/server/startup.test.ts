// What runs as the process starts (src/server/core/startup.ts, run by the
// Nitro plugin in src/server/startupPlugin.ts): checks, migrations, the
// setup link. e2e/boot.spec.ts proves the built server does it before any
// request arrives.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startup } from "../../src/server/core/startup";
import { useTempDataDir } from "../helpers/server";

const temp = useTempDataDir();
const FIXED = "startup-setup-token-0123456789abcdef";
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  log.mockRestore();
  error.mockRestore();
});

test("opens and migrates the database and prints the setup link", () => {
  const exit = vi.fn();
  startup({ DATA_DIR: temp.dir, TALLY_SETUP_TOKEN: FIXED }, exit);
  expect(exit).not.toHaveBeenCalled();
  expect(existsSync(join(temp.dir, "tally.db"))).toBe(true);
  expect(String(log.mock.calls[0]?.[0])).toContain(`/setup?token=${FIXED}`);
});

test("a bad configuration exits with the fix-it message alone, and never the key", () => {
  const exit = vi.fn();
  const key = Buffer.alloc(31, 9).toString("base64");
  startup({ DATA_DIR: temp.dir, TALLY_SECRET_KEY: key }, exit);
  expect(exit).toHaveBeenCalledWith(1);
  expect(String(error.mock.calls[0]?.[0])).toMatch(/^Tally can't start: TALLY_SECRET_KEY must be base64/);
  expect(JSON.stringify(error.mock.calls)).not.toContain(key);
  expect(log).not.toHaveBeenCalled();
});

test("does nothing during the build's prerender", () => {
  const exit = vi.fn();
  startup({ DATA_DIR: temp.dir, TSS_PRERENDERING: "true", TALLY_SECRET_KEY: "nonsense" }, exit);
  expect(exit).not.toHaveBeenCalled();
  expect(log).not.toHaveBeenCalled();
  expect(existsSync(join(temp.dir, "tally.db"))).toBe(false);
});
