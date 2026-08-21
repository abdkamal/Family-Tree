#!/usr/bin/env bash
set -euo pipefail

# The source is bind-mounted. Dependencies live in a Docker volume so they are
# retained across restarts and never borrow host architecture-specific modules.
LOCK_MARKER="/app/node_modules/.family-tree-package-lock.sha256"
LOCK_HASH="$(sha256sum /app/package-lock.json | awk '{print $1}')"
if [ ! -d /app/node_modules/.bin ] || [ ! -f "$LOCK_MARKER" ] || [ "$(cat "$LOCK_MARKER")" != "$LOCK_HASH" ]; then
  echo "[dev] installing locked dependencies into the named volume..."
  # Keep downloads in a named cache: retries after a transient network failure
  # resume from cached packages instead of starting from zero.
  npm config set fetch-retries 6
  npm config set fetch-retry-mintimeout 2000
  npm config set fetch-retry-maxtimeout 30000
  npm config set fetch-timeout 300000
  npm ci --include=dev --prefer-offline --no-audit --no-fund
  printf '%s\n' "$LOCK_HASH" > "$LOCK_MARKER"
fi

echo "[dev] starting Next.js development server on 0.0.0.0:3000"
exec npm run dev -- --hostname 0.0.0.0 --port 3000
