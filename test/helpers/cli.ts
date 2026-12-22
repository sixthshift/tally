// The server commands as the image runs them: the bundle `bun run build` puts
// at .output/cli.mjs, built to a temp folder, in a process of its own beside
// this one, which stands in for the running server.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll } from "vitest";

/** TEST ONLY. The commands refuse the dev key, as production does. */
export const TEST_KEY = "bkY5E/117FQKpEq2zD8ihgxakBuEqagIbL2m5Fe1GVw=";

export type CliRun = { code: number | null; stdout: Buffer; stderr: string };

/** Build the commands once for the file. Call at a test file's top level. */
export function useBuiltCli() {
  let folder = "";
  beforeAll(() => {
    folder = mkdtempSync(join(tmpdir(), "tally-cli-"));
    const built = spawnSync(process.execPath, [resolve("src/cli/build.ts"), join(folder, "cli.mjs")], { encoding: "utf8" });
    if (built.status !== 0) throw new Error(`the commands did not build: ${built.stderr}`);
  });
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  return {
    get file() {
      return join(folder, "cli.mjs");
    },
    /** Run a command to its end. Only `env` reaches it, beside PATH. */
    run(args: string[], env: Record<string, string>): Promise<CliRun> {
      return new Promise((done, fail) => {
        const child = spawn(process.execPath, ["--no-env-file", join(folder, "cli.mjs"), ...args], {
          cwd: folder,
          env: { PATH: process.env.PATH ?? "", ...env },
        });
        const stdout: Buffer[] = [];
        let stderr = "";
        child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
        child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
        child.on("error", fail);
        child.on("close", (code) => done({ code, stdout: Buffer.concat(stdout), stderr }));
      });
    },
  };
}
