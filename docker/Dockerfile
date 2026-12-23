# tally — one container, SQLite and photos on a volume.
#
# Built from the repo root: `docker build -f docker/Dockerfile .`. The build
# context's ignore file is Dockerfile.dockerignore beside this file. GitHub
# Actions (.github/workflows/docker.yml) builds and publishes it to ghcr.io on
# every push to main; docker-compose.yml here pulls that image.
#
# Bun is pinned to the same version as .devcontainer/Dockerfile and the CI
# workflow. It must be 1.4 or newer: 1.3.x cannot parse the server this stack
# builds.

# --- Stage 1: install and build -------------------------------------------
FROM oven/bun:1.4.5 AS build
WORKDIR /app

# Dependencies first so the install layer is cached while source changes.
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
# The commit this image is built from, for Settings to show beside the version:
# there is no .git here. After the install, so a new commit keeps that layer.
ARG TALLY_COMMIT=""
ENV TALLY_COMMIT=$TALLY_COMMIT
# `build` sets NODE_ENV=production itself. If the build boots the server to
# prerender the SPA shell, that creates ./data inside this stage; it is not
# copied forward.
RUN bun run build

# --- Stage 2: runtime ------------------------------------------------------
# `-slim` is Debian slim plus Bun: bun:sqlite is built into the binary and
# .output bundles every dependency, so nothing else is needed at runtime.
FROM oven/bun:1.4.5-slim
WORKDIR /app

COPY --from=build /app/.output ./.output

# The server opens DATA_DIR and applies migrations before the first request, so
# migrations run on every start; no separate step is needed.
# HOST=0.0.0.0 so the Nitro bun preset listens beyond the container loopback.
# TALLY_SECRET_KEY and TALLY_PUBLIC_URL are deliberately not set here: they are
# per-deployment, and the server refuses to start in production without the key.
ENV DATA_DIR=/data \
    NODE_ENV=production \
    PORT=9977 \
    HOST=0.0.0.0

# tally.db and photos/ live here. Runs as root, so a bind-mounted
# host directory works without ownership setup.
VOLUME /data
EXPOSE 9977

# The slim image has no curl; Bun's own fetch probes the liveness route.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["bun", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 9977) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["bun", "run", ".output/server/index.mjs"]
