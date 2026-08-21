#!/usr/bin/env bash
set -euo pipefail
docker compose -f compose.dev.yaml logs -f --tail=100 family-dev
