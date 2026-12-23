# Using Claude Code and Codex in this DevContainer

Claude Code and Codex run inside the container, following the personal devcontainer standard (see the `devcontainer` skill in dotfiles — the source of truth for versions and conventions).

## Setup

1. **Ensure Docker is running**, Codex is logged in on the host (`~/.codex/auth.json` must exist), and `ssh-agent` has your key (`ssh-add --apple-use-keychain`, or `AddKeysToAgent yes` in `~/.ssh/config`) — git auth inside the container comes from agent forwarding, not mounted keys.
2. **Open in VS Code** → `Dev Containers: Reopen in Container` (first build takes a few minutes).
3. **Authenticate Claude** once, inside the container:

```bash
claude auth login
```

Claude config persists in `claude-config`. Host Codex auth is imported into the separate `codex-config` volume during container creation; subsequent token refreshes stay container-local. Both volumes survive rebuilds.

## Every start

`.devcontainer/post-start.sh` runs on each container start (~15s): it reinstalls Claude Code, Codex, and the global dev tools to current, then runs `bun install` so a branch switch can't leave `node_modules` stale. Every step tolerates failure — if a download can't reach the network you get a warning on stderr and the version baked into the image, never a container that refuses to start. Edit the script and restart; no rebuild needed. Same for the aliases in `.devcontainer/shell-config.sh` — edit, then open a new shell.

## Using Claude Code

```bash
claude       # interactive; starts in auto mode, where a classifier reviews risky actions
```

## Using Codex

```bash
codex        # interactive
codexd       # codex --yolo (alias)
```

## Isolation model — what's actually true

`codexd` skips Codex's approval prompts. That is acceptable here because of what this container can and cannot reach:

- ✅ **No host filesystem** beyond this project's workspace and the explicit read-only Codex credential file.
- ✅ **No SSH keys in the container** — agent forwarding only; keys can be used for git, never read.
- ✅ **No docker socket** — the host Docker daemon is unreachable.
- ⚠️ **Full network egress.** A prompt-injected agent could exfiltrate anything readable inside the container: this project's source, agent credentials, whatever is in `.devcontainer/.env`, and the cards in `./data/`, which the public development key opens unless you set your own. Don't put real cards in it. Accepted risk — keep only low-value dev credentials in `.env`. If this project ever holds credentials whose theft would hurt, add the egress firewall (see the skill's optional blocks).
- ⚠️ Both agents run as **root inside the container** — full access within it, by design.

## Project specifics

**No database service.** Tally stores data in SQLite via `bun:sqlite`, in `./data/` inside the workspace — there is no `db` container, no `DATABASE_URL`, and no entry in the skill's host port registry. If the project ever moves to Postgres, re-run the `devcontainer` skill rather than hand-adding a service.

Forwarded ports:

| Port | What |
|---|---|
| 9977 | Tally dev server (`bun run dev`). With the machine-wide Traefik (`LocalWorkspace/devproxy`) running, also http://tally.localhost on port 80, via the `traefik.*` labels in `docker-compose.dev.yml` |
| 4983 | Drizzle Studio (`bunx drizzle-kit studio`), published on host port 4987 so it doesn't collide with another project's container; `drizzle-kit` is a project dev dependency, so nothing is installed globally |

Port 9978 (the e2e server) is used inside the container only and is not published.

**Playwright's Chromium is baked into the image**, with `lsof`, which one browser test uses. The `Dockerfile` names Playwright's version, and each version wants its own Chromium. After `@playwright/test` moves in `package.json`, change it there too and rebuild. Until then, `bunx playwright install chromium` fetches the new one.

**Passkeys in dev.** WebAuthn needs a secure context. Browsers grant that to `localhost` and `*.localhost` over plain HTTP, so open the dev server on one of those names, not a LAN IP.

## Volumes and persistence

- `claude-config` → `/root/.claude` — auth/settings, survives rebuilds
- `codex-config` → `/root/.codex` — imported host auth plus container settings, survives rebuilds
- `tally-node-modules` → `/workspace/node_modules` — container-private so Linux and macOS native binaries don't collide

No `postgres-data` or `dind-storage` — neither sidecar is in use. The SQLite file and photos live under `./data/` on the workspace bind mount, so they persist on the host and are **not** covered by a container volume.

## Departures from standard

- **Bun 1.4.5, not the skill's 1.3.9.** Pinned to match the runtime image (`oven/bun:1.4.5`): 1.4.4 and 1.4.5 fix security faults, and Bun 1.3.x cannot parse the server Nitro builds for this stack. The invariant block no longer matches the skill template's, so it shares little of Docker's layer cache with other projects.
- **A new Bun needs a rebuild.** Bun is baked into the image, and `post-start.sh` doesn't update it. After the pin moves, run `Dev Containers: Rebuild Container`; `bun --version` shows which one you have.
- **`init: true` in the compose file.** tini reaps the zombie processes `sleep infinity` would otherwise collect (esbuild, bun, headless Chromium from e2e runs).
- **`env_file: .env`, not `.devcontainer/.env`.** The template's path assumes the merge pattern. With a single compose file the project dir is `.devcontainer/` itself, so `.env` is the right path.
- **Port 5173 not forwarded.** Vite runs on 9977 with `strictPort`; nothing listens on 5173.

## Troubleshooting

Rebuild from the Command Palette: `Dev Containers: Rebuild Container`.
