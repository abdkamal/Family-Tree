#!/usr/bin/env bash
# يشغّل اختبارات التكامل و E2E في بيئة معزولة (قاعدة بيانات وتطبيق مؤقتان)،
# ثم ينظّف. لا يمسّ الإنتاج. يُشغَّل على السيرفر من /opt/family-tree.
set -uo pipefail
cd "$(dirname "$0")/.."

NET=familytest_net
TDB=family-test-db
TWEB=family-test-web
IMG=family-tree-web:latest
TEST_DB_URL="postgresql://test:testpass@${TDB}:5432/familytest?schema=public"
NODE_IMG=node:20-bookworm-slim
RESULT=0

cleanup() {
  echo "[test] cleanup..."
  docker rm -f "${TWEB}" "${TDB}" >/dev/null 2>&1 || true
  docker network rm "${NET}" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

echo "[test] creating network + test database..."
docker network create "${NET}" >/dev/null
docker run -d --name "${TDB}" --network "${NET}" \
  -e POSTGRES_PASSWORD=testpass -e POSTGRES_USER=test -e POSTGRES_DB=familytest \
  postgres:17-bookworm >/dev/null

echo "[test] waiting for test DB..."
for i in $(seq 1 30); do
  if docker exec "${TDB}" pg_isready -U test -d familytest >/dev/null 2>&1; then break; fi
  sleep 2
done

echo "[test] applying migrations to test DB..."
docker run --rm --network "${NET}" -v /opt/npm-cache:/root/.npm \
  -v /opt/family-tree:/app -w /app -e DATABASE_URL="${TEST_DB_URL}" \
  "${NODE_IMG}" bash -lc '(apt-get update -qq && apt-get install -y -qq openssl) >/dev/null 2>&1; npx prisma migrate deploy'

echo "[test] running integration tests..."
docker run --rm --network "${NET}" -v /opt/npm-cache:/root/.npm \
  -v /opt/family-tree:/app -w /app -e DATABASE_URL="${TEST_DB_URL}" \
  "${NODE_IMG}" bash -lc '(apt-get update -qq && apt-get install -y -qq openssl) >/dev/null 2>&1; npm run test:integration'
RESULT=$(( RESULT + $? ))

echo "[test] starting test app instance..."
docker run -d --name "${TWEB}" --network "${NET}" \
  -e NODE_ENV=production -e TZ=Asia/Gaza \
  -e DATABASE_URL="${TEST_DB_URL}" \
  -e SESSION_SECRET=test-session-secret-value-1234567890 \
  -e ADMIN_USERNAME=admin -e ADMIN_INITIAL_PASSWORD=admin-e2e-password \
  -e ADMIN_FORCE_CHANGE=false \
  -e APP_TITLE="شجرة العائلة" \
  "${IMG}" >/dev/null

echo "[test] waiting for app health..."
for i in $(seq 1 40); do
  if docker exec "${TWEB}" wget -qO- http://127.0.0.1:3000/api/health 2>/dev/null | grep -q '"db":true'; then
    echo "[test] app healthy"; break
  fi
  sleep 2
done

echo "[test] running Playwright E2E..."
docker run --rm --network "${NET}" -v /opt/family-tree:/app -w /app \
  -e E2E_BASE_URL="http://${TWEB}:3000" \
  -e E2E_ADMIN_USER=admin -e E2E_ADMIN_PASS=admin-e2e-password \
  mcr.microsoft.com/playwright:v1.50.1-noble \
  bash -lc 'npx playwright test 2>&1 | tail -45'
RESULT=$(( RESULT + $? ))

echo "[test] DONE. aggregate result=${RESULT}"
exit "${RESULT}"
