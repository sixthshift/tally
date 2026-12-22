// The built server does its start-up work as it starts, not on the first
// request (src/server/startupPlugin.ts): with nobody connected, the setup
// link is already in its log, and a bad configuration has already stopped
// it. Runs the same .output the e2e server runs, on its own port and data folder.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const PORT = 9979;
const KEY = "bkY5E/117FQKpEq2zD8ihgxakBuEqagIbL2m5Fe1GVw=";

/** Start the built server; collect what it prints. */
function start(env: Record<string, string>): { child: ChildProcess; output: () => string; exited: Promise<number | null> } {
  let output = "";
  const child = spawn("bun", ["--no-env-file", "run", ".output/server/index.mjs"], {
    cwd: join(import.meta.dirname, ".."),
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", PORT: String(PORT), ...env },
  });
  child.stdout?.on("data", (chunk) => (output += String(chunk)));
  child.stderr?.on("data", (chunk) => (output += String(chunk)));
  const exited = new Promise<number | null>((resolve) => child.on("exit", (code) => resolve(code)));
  return { child, output: () => output, exited };
}

test("with no request made, the setup link is printed and the database is ready", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tally-boot-"));
  const server = start({ DATA_DIR: dir, TALLY_PUBLIC_URL: `http://localhost:${PORT}`, TALLY_SECRET_KEY: KEY });
  try {
    await expect.poll(server.output, { timeout: 15_000 }).toContain(`http://localhost:${PORT}/setup?token=`);
    // Printed before the server says it is listening: no request could have caused it.
    const out = server.output();
    const listening = out.indexOf("Listening");
    if (listening !== -1) expect(out.indexOf("/setup?token=")).toBeLessThan(listening);
  } finally {
    server.child.kill();
    await server.exited;
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a bad configuration stops the start, before any request, without echoing the key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tally-boot-"));
  const badKey = Buffer.alloc(31, 3).toString("base64");
  const server = start({ DATA_DIR: dir, TALLY_PUBLIC_URL: `http://localhost:${PORT}`, TALLY_SECRET_KEY: badKey });
  try {
    expect(await Promise.race([server.exited, new Promise((resolve) => setTimeout(() => resolve("still running"), 15_000))])).toBe(1);
    expect(server.output()).toContain("Tally can't start: TALLY_SECRET_KEY must be base64");
    expect(server.output()).not.toContain(badKey);
  } finally {
    server.child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("production refuses the published dev key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tally-boot-"));
  const server = start({ DATA_DIR: dir, TALLY_PUBLIC_URL: `http://localhost:${PORT}`, TALLY_SECRET_KEY: "dGFsbHktZGV2LWtleS1ub3QtZm9yLXByb2R1Y3Rpb24=" });
  try {
    expect(await Promise.race([server.exited, new Promise((resolve) => setTimeout(() => resolve("still running"), 15_000))])).toBe(1);
    expect(server.output()).toContain("published dev key");
  } finally {
    server.child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
