// The e2e project: the production build, served the way the image serves it,
// driven by a real browser. vitest proves the parts; this proves they were assembled.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Not 9977: that is the dev server's, and it is strictPort.
const PORT = 9978;

// A fixed path, emptied by the command, so a failed run's database is still
// there to open afterwards.
export const DATA_DIR = join(tmpdir(), "tally-e2e");

/** The setup token the server starts with, so auth.spec.ts can open the setup link. */
export const SETUP_TOKEN = "e2e-setup-token-not-a-secret-0123456789";

// TEST ONLY. A fixed TALLY_SECRET_KEY (32 bytes, base64) for the e2e server,
// which runs the production build and so refuses to start without one. Never
// use it anywhere else.
const TEST_SECRET_KEY = "bkY5E/117FQKpEq2zD8ihgxakBuEqagIbL2m5Fe1GVw=";

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "../playwright-report" }]] : "list",
  outputDir: "../test-results",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // Phone-first: the people using it carry it to the register.
  projects: [{ name: "phone", use: { ...devices["Pixel 7"] } }],
  webServer: {
    command: `rm -rf ${DATA_DIR} && mkdir -p ${DATA_DIR} && bun run build && bun --no-env-file run .output/server/index.mjs`,
    cwd: "..",
    url: `http://localhost:${PORT}/api/health`,
    // Never another server: one already running has a database these specs did not make.
    reuseExistingServer: false,
    timeout: 120_000,
    // TALLY_E2E=1 builds in, and switches on, the test-only seed route and browser hook (src/globals.d.ts).
    env: {
      PORT: String(PORT),
      DATA_DIR,
      TALLY_PUBLIC_URL: `http://localhost:${PORT}`,
      TALLY_SECRET_KEY: TEST_SECRET_KEY,
      TALLY_SETUP_TOKEN: SETUP_TOKEN,
      TALLY_E2E: "1",
      // Every spec's browser connects from loopback. Trusting loopback as a
      // proxy lets each test name its own client address in X-Forwarded-For
      // (./fixtures.ts), so the suite's many sign-ups don't share one
      // address's login rate limit, as they would on a real server.
      TALLY_TRUSTED_PROXY: "127.0.0.1, ::1",
      // Set on purpose: the production build must ignore it (e2e/auth.spec.ts).
      TALLY_DEV_LOGIN: "1",
    },
    stdout: "ignore",
    stderr: "pipe",
  },
});
