// What this build is, written in by vite.config.ts. The version is
// package.json's, which the release workflow moves (scripts/version.ts).
declare const __TALLY_VERSION__: string;
declare const __TALLY_COMMIT__: string;

/** Such as "Tally 0.2.0 · 8e61725". Without the commit when the build wasn't told it. */
export const BUILD: string = [`Tally ${__TALLY_VERSION__}`, __TALLY_COMMIT__].filter(Boolean).join(" · ");
