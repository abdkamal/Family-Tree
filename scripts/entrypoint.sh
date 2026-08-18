#!/usr/bin/env bash
set -e

echo "[entrypoint] preparing storage..."
mkdir -p "${STORAGE_DIR:-/app/storage}/uploads" "${STORAGE_DIR:-/app/storage}/backups"
chown -R app:app "${STORAGE_DIR:-/app/storage}" || true

echo "[entrypoint] applying database migrations..."
ok=0
for i in $(seq 1 30); do
  if gosu app npx prisma migrate deploy; then
    ok=1
    break
  fi
  echo "[entrypoint] database not ready yet (attempt $i)... retrying in 2s"
  sleep 2
done
if [ "$ok" -ne 1 ]; then
  echo "[entrypoint] FATAL: migrations failed after retries" >&2
  exit 1
fi

echo "[entrypoint] seeding initial data (idempotent)..."
gosu app node --import tsx prisma/seed.ts || echo "[entrypoint] seed step reported an issue (continuing)"

echo "[entrypoint] starting application..."
exec gosu app "$@"
