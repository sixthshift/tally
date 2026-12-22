/**
 * True only in a build made with TALLY_E2E=1 (e2e/playwright.config.ts sets it).
 * vite.config.ts defines it; it gates the e2e seed route (src/routes/api/e2e.ts)
 * and the browser hook in src/client/data.ts, so any other build compiles both out.
 */
declare const __TALLY_E2E__: boolean;

/** The migrations this version of Tally has. Defined only in the server commands' bundle (src/cli/build.ts). */
declare const __TALLY_MIGRATIONS__: { id: number; name: string }[];
