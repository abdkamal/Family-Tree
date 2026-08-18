#!/usr/bin/env bash
# مُثبِّت المشروع على مضيف يدعم Docker. آمن: لا يمسّ أي stack آخر.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== شجرة العائلة: التثبيت =="

# 1) التحقق من Docker و Compose
if ! command -v docker >/dev/null 2>&1; then
  echo "خطأ: Docker غير مثبّت." >&2
  exit 1
fi
if ! docker compose version >/dev/null 2>&1; then
  echo "خطأ: Docker Compose plugin غير متوفّر." >&2
  exit 1
fi

# 2) إعداد .env وتوليد الأسرار
bash scripts/gen-secrets.sh

# 3) مجلدات التخزين
mkdir -p storage/uploads storage/backups
touch storage/uploads/.gitkeep storage/backups/.gitkeep

# 4) توليد lockfile إن لم يوجد (باستخدام حاوية node — لا حاجة لـ node على المضيف)
if [ ! -f package-lock.json ]; then
  echo "[install] توليد package-lock.json..."
  docker run --rm -v "$PWD":/app -w /app node:20-bookworm-slim \
    npm install --package-lock-only --no-audit --no-fund
fi

# 5) توليد أول migration إن لم توجد
if [ ! -d prisma/migrations ] || [ -z "$(ls -A prisma/migrations 2>/dev/null || true)" ]; then
  echo "[install] توليد initial migration..."
  bash scripts/gen-initial-migration.sh
fi

# 6) البناء والتشغيل
echo "[install] بناء الصورة..."
docker compose build

echo "[install] تشغيل الخدمات..."
docker compose up -d

echo "[install] انتظار صحة التطبيق..."
for i in $(seq 1 30); do
  if docker compose ps family-web | grep -q "healthy"; then
    echo "[install] التطبيق يعمل بصحة جيدة."
    break
  fi
  sleep 3
done

echo
echo "== اكتمل التثبيت =="
echo "لعرض كلمة مرور المدير الأولية (تظهر مرة واحدة):"
echo "  docker compose logs family-web | grep -A4 'حساب المدير'"
getenv() { grep -E "^$1=" .env | head -n1 | cut -d= -f2- | sed 's/^\"//;s/\"$//'; }
echo "الرابط: http://$(getenv APP_BIND_IP):$(getenv APP_PORT)"
