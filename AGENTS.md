# tally

A self-hosted gift-card manager for a few people who share cards. Public HTTPS URL, passkey login, phone-first PWA with an offline copy.

## Docs

- [`docs/README.md`](docs/README.md) — the handbook's front page: which page answers which question
- [`docs/intent.md`](docs/intent.md) — why, who it's for, the proposition and its assumptions, what it refuses to do, the decisions and the alternatives turned down, the threat model
- [`docs/spec.md`](docs/spec.md) — the contract: user flows, data model, balance rules, sync, security rules, API, pages, definition of done, and where the code differs today
- [`docs/architecture.md`](docs/architecture.md) — where each responsibility lives, and which check covers a change

Keep the argument in `docs/`; keep operating constraints here.

## Constraints

- **Stack:** TanStack Start (React 19) in SPA mode, Vite run through Bun, Nitro's Bun preset, Tailwind 4, `@sixthshift/design-system`, SQLite via `bun:sqlite` with Drizzle as the query builder, vitest, Biome, Playwright. One Docker container, SQLite and photos on a volume.
- **Routing is code:** `src/routes/root.tsx` is the root; each page is a folder under `src/routes/` with `route.tsx` (`createRoute`, page via `lazyRouteComponent`) and `page.tsx`; `src/routes/routes.ts` builds the tree; `src/routes/api/` holds server routes, added on the server only. No `createFileRoute`.
- **Rendering:** SPA mode in production as in dev (`src/server/shellMode.ts`). Don't give a route `ssr`. Pages read data from `src/client/` hooks over IndexedDB, never from route loaders (spec §6).
- **Migrations:** `src/db/migrations/NNN_name.sql`, applied by `migrate.ts` on boot. drizzle-kit only generates SQL to review.
- **Money:** integer cents, never floats. The balance is never stored; `balanceOf` in `src/domain/ledger/` works it out (spec §5).
- **Security:** every server function starts with `requireUser()`; every card, entry or photo access goes through `requireMember()` (spec §7.2). Card numbers, PINs and photos are encrypted with `TALLY_SECRET_KEY` (spec §7.4). Secrets never reach logs, errors or IndexedDB (PINs). Don't weaken a rule in spec §7 without a row in `docs/intent.md`.
- **Port:** 9977 everywhere (dev, `bun run start`, the image). e2e uses 9978.
- **Locale:** en-AU spelling, AUD, dates like "12 Mar 2027". UUID ids, zod validation.
- **Gate:** `bun run check`, `bun run lint`, `bun run test` (vitest; never `bun test`), `bun run e2e`. Files named `*.dom.test.tsx` get happy-dom; everything else runs in node.

## Bun

- `bun <file>`, `bun install`, `bun run <script>`, `bunx <package>`. Bun loads `.env` itself; no dotenv.
- HTTP is TanStack Start's server. Don't add `express` or a second server.
- `bun:sqlite` with `drizzle-orm/bun-sqlite`. Don't use `better-sqlite3`.
- Prefer `Bun.file` over `node:fs` readFile/writeFile, except in code vitest runs through Vite's module runner, where `node:fs` is safer.
