import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { rootRoute } from "@tanstack/virtual-file-routes";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vitest/config";
import { staticRouteRules } from "./src/server/core/headers.ts";
import { serviceWorkerPlugin } from "./src/sw/plugin.ts";

// nitro is the deploy adapter (dev server + .output build). Under vitest it
// combines with tanstackStart to inline React's CJS build into the module
// runner ("module is not defined"), so it is left out of the test config.
const testing = Boolean(process.env.VITEST);

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

/** The commit being built: TALLY_COMMIT if given (the image is built without .git), else git's answer, else "". */
function commit(): string {
  if (process.env.TALLY_COMMIT) return process.env.TALLY_COMMIT.slice(0, 7);
  try {
    return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

export default defineConfig({
  // 9977 is tally's port everywhere — dev, `bun run start` and the image.
  // strictPort fails loud rather than hopping to a port the devcontainer does not publish.
  server: { port: 9977, strictPort: true },
  // TALLY_E2E=1 (set by e2e/playwright.config.ts) builds in the browser hook
  // the e2e specs drive the data layer through (src/client/data.ts). Any
  // other build compiles it out.
  define: {
    __TALLY_E2E__: JSON.stringify(process.env.TALLY_E2E === "1"),
    // What Settings and the server's log say is running (src/lib/version.ts).
    __TALLY_VERSION__: JSON.stringify(version),
    __TALLY_COMMIT__: JSON.stringify(commit()),
  },
  plugins: [
    tanstackStart({
      spa: { enabled: true },
      // Routing is code: src/routes/routes.ts builds the tree with createRoute.
      // Start still runs its route generator to build the asset manifest, so
      // it is handed the root alone and an output path nothing imports.
      router: { virtualRouteConfig: rootRoute("root.tsx"), generatedRouteTree: "../.tanstack/routeTree.gen.ts" },
    }),
    // Nitro serves the built assets and public/'s files itself, before Start's middleware; the route rules give them the security headers too (docs/spec.md §7.5).
    ...(testing
      ? []
      : [
          nitro({
            preset: "bun",
            compressPublicAssets: { gzip: true, brotli: true },
            routeRules: staticRouteRules(),
            // Boot checks, migrations and the setup link, as the process starts rather than on the first request.
            plugins: ["./src/server/startupPlugin.ts"],
          }),
        ]),
    viteReact(),
    tailwindcss(),
    // Emits public/sw.js from src/sw/ during the client build; see the plugin for why it is not a post-build step.
    serviceWorkerPlugin(),
  ],
  test: {
    // Two projects, told apart by file name. Everything is node — pure logic,
    // repositories, server functions, and components through `renderToString` —
    // except `*.dom.test.tsx`, which gets happy-dom and Testing Library so an
    // interaction can be driven rather than read.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          include: ["test/**/*.test.{ts,tsx}"],
          exclude: ["test/**/*.dom.test.tsx"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          include: ["test/**/*.dom.test.tsx"],
          environment: "happy-dom",
          setupFiles: ["./vitest.setup.ts"],
        },
      },
    ],
  },
});
