#!/usr/bin/env bash
# يبني أصول Next.js على المضيف باستخدام node_modules المثبّتة مسبقًا،
# تمهيدًا لبناء صورة runtime عبر Dockerfile.runtime (يتجنّب npm ci داخل البناء).
set -e
cd "$(dirname "$0")/.."

CACHE="${NPM_CACHE_DIR:-/opt/npm-cache}"
docker run --rm --network host -v "${CACHE}:/root/.npm" -v "$PWD:/app" -w /app \
  node:22-bookworm-slim bash -lc '
    (apt-get update -qq && apt-get install -y -qq openssl) >/dev/null 2>&1
    npx prisma generate
    NEXT_TELEMETRY_DISABLED=1 npm run build
  '
# Next standalone ينسخ .env الجذر إلى .next/standalone/.env فتُخبَز الأسرار في الصورة؛
# نحذفها قبل أن يقرأها Dockerfile.runtime (والـ dockerignore يحجبها أيضًا).
rm -f .next/standalone/.env .next/standalone/.env.* 2>/dev/null || true
echo "[prebuild] done — .next ready"
