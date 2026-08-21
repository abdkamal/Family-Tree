#!/usr/bin/env bash
set -euo pipefail
docker compose -f compose.dev.yaml restart family-dev
