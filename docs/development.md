# Development

[Architecture](architecture.md) says where each responsibility lives.

## Prerequisites

- [Bun](https://bun.sh) 1.4.5, the version the image and GitHub Actions use. Older versions have known security faults. `bun --version` shows yours, and `curl -fsSL https://bun.sh/install | bash -s "bun-v1.4.5"` installs it. In the devcontainer, [rebuild](../.devcontainer/CLAUDE_CODE_USAGE.md#troubleshooting) instead.
- Docker, only to use the devcontainer or build the image yourself.

## Develop

```bash
bun install
bun run dev
```

It serves http://localhost:9977, on all network interfaces. A second dev server fails instead of moving to another port.

Use `localhost` or `tally.localhost`, not a LAN address. Browsers allow passkeys over plain `http://` only on those names.

Delete `./data/` to start again from an empty instance.

### Signing in without a passkey

Set `TALLY_DEV_LOGIN=1` (in `.devcontainer/.env`, or in front of `bun run dev`) and the sign-in page gets a **Skip passkey (dev)** button. It signs you in as **Dev**, an admin with a wallet of its own and no passkey. It skips the passkey check when making a device link. **Reveal PIN doesn't work for Dev**: it always needs a real passkey. To try it, make a device link as Dev, sign out, then open the link to register a passkey.

It is left out of production builds. While it is on, anyone on your network who can reach port 9977 can sign in as Dev.

`TALLY_SECRET_KEY` is optional here: dev and tests have [a fixed key](spec.md#74-encryption-at-rest). That key is public, in the source, so don't put real cards in a dev server that uses it.

## The gate

Run before every commit:

```bash
bun run check   # tsc --noEmit
bun run lint    # Biome: format, imports and lint rules, read-only
bun run test    # vitest run, under Bun
bun run e2e     # Playwright over the production build
```

- `bun test` is a different runner and will not work.
- After adding a migration, run `bun --bun vitest --clearCache`. Vitest caches the bundled list of migrations between runs, so tests that open the app's database would miss the new one.
- `bun run e2e` builds the app itself and serves it on port 9978 over an empty database in your temp folder, so the dev server can stay up. The devcontainer has what it needs. Elsewhere, install Playwright's Chromium once, with `bunx playwright install --with-deps chromium`, and `lsof` if you don't have it. A failed spec leaves a screenshot and a trace in `test-results/` (`bunx playwright show-trace <trace.zip>`).
- The specs share that server and run in file-name order. `journeys.spec.ts` uses the one-time setup link, which works only while nobody has an account. So a spec that signs anyone up needs a name that sorts after it.

## The devcontainer

`.devcontainer/` is a Debian container with Bun, Chromium for the browser tests, Claude Code, Codex and the TypeScript language server. It is Linux, like the server Tally runs on, so run the gate there. From the host, that is `docker exec tally-dev bun run check`, and so on. `.devcontainer/CLAUDE_CODE_USAGE.md` covers the rest, including its settings file.

`node_modules` lives in a volume there, because macOS and Linux need different native binaries. Run `bun install` on the host separately if you work there too.

## Run from a build

```bash
bun run build
bun run start
```

Environment:

- `DATA_DIR` — where `tally.db` and `photos/` live. Defaults to `./data`, and is created if missing.
- `PORT` — defaults to 9977.
- `TALLY_SECRET_KEY` and `TALLY_PUBLIC_URL` — [required](../README.md#configuration).
- `TALLY_TRUSTED_PROXY` — optional. See [the proxy and client addresses](deploy.md#the-proxy-and-client-addresses).

The build also bundles [the server commands](spec.md#76-commands-on-the-server) to `.output/cli.mjs`. Run them with the same environment as the server.

## Versions and releases

**Every push to `main` that passes [the gate](#the-gate) is a release.** Nobody edits the version by hand. `scripts/version.ts` reads the commit messages since the last release and moves `package.json`'s version by the largest change among them:

| A commit starting | Moves |
|---|---|
| `feat:` | 0.**1**.0 to 0.**2**.0 |
| `feat!:`, or with a `BREAKING CHANGE:` footer | **0**.2.0 to **1**.0.0 |
| anything else | 0.1.**0** to 0.1.**1** |

The workflow publishes the image as `latest` and by its version. Then it commits the new version to `main`, tags it, and makes a GitHub release. The `feat:` and `fix:` subjects are the release's notes, so write them for someone who uses Tally.

**Run `git pull` after a release**, to get the version's commit before your next push. Settings shows the version and commit a phone is running, and the server's log shows its own as it starts.

If two pushes land close together, the first run can end with an error at "record the version". The second run then releases both.

## Building the image

GitHub Actions publishes it for each release. To build it yourself, from the repo root:

```bash
image=tally:built-$(date +%Y%m%d-%H%M%S)
docker build -f docker/Dockerfile -t "$image" . && echo "TALLY_IMAGE=$image"
```

Each build has a new name, so none replaces an image someone may need for [going back](deploy.md#going-back-a-version). `docker image rm` and its name removes one.

To run your build with the compose file, in the same terminal:

```bash
cd docker
TALLY_IMAGE=$image docker compose up -d
```

To run it for real, put the line the build printed in `.env` instead, or the next `docker compose` command looks for the published image. [Updating](deploy.md#an-image-you-built-yourself) has the steps for a newer build.

`TALLY_SECRET_KEY` and `TALLY_PUBLIC_URL` must be set. For a local try-out, `TALLY_PUBLIC_URL=http://localhost:9977` is fine.
