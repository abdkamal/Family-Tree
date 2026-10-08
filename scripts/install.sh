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

# أمر compose الصحيح (يراعي نسخ العائلات المتعددة) بعد وجود .env
# shellcheck source=scripts/lib-compose.sh
source scripts/lib-compose.sh

# 3) مجلدات التخزين
mkdir -p storage/uploads storage/backups
touch storage/uploads/.gitkeep storage/backups/.gitkeep

# 4) توليد lockfile إن لم يوجد (باستخدام حاوية node — لا حاجة لـ node على المضيف)
if [ ! -f package-lock.json ]; then
  echo "[install] توليد package-lock.json..."
  docker run --rm -v "$PWD":/app -w /app node:22-bookworm-slim \
    npm install --package-lock-only --no-audit --no-fund
fi

# 5) توليد أول migration إن لم توجد
if [ ! -d prisma/migrations ] || [ -z "$(ls -A prisma/migrations 2>/dev/null || true)" ]; then
  echo "[install] توليد initial migration..."
  bash scripts/gen-initial-migration.sh
fi

# 6) البناء والتشغيل
echo "[install] المشروع: ${PROJECT_NAME}"
if is_instance_mode && docker image inspect "${APP_IMAGE_VALUE}" >/dev/null 2>&1; then
  # وسم مثبّت موجود قد تستعمله عائلات أخرى: لا نبني فوقه (سيغيّر إصدارها عند إعادة إنشاء حاويتها)
  echo "[install] الصورة ${APP_IMAGE_VALUE} موجودة — لن تُعاد بناؤها. نستعملها كما هي."
  BUILD=0
else
  BUILD=1
fi
echo "[install] بناء الصورة..."
if [ "${BUILD}" -eq 1 ]; then
  "${COMPOSE[@]}" build
fi

ensure_age_backup_image || { echo "[install] فشل تجهيز صورة النسخ" >&2; exit 1; }
echo "[install] تشغيل الخدمات..."
if is_instance_mode && [ "${BUILD}" -eq 0 ]; then
  "${COMPOSE[@]}" up -d --no-build
else
  "${COMPOSE[@]}" up -d
fi

echo "[install] انتظار صحة التطبيق..."
if wait_healthy family-web 30; then
  echo "[install] التطبيق يعمل بصحة جيدة."
else
  echo "[install] تحذير: لم تصل الحاوية إلى healthy — راجع: ${COMPOSE[*]} logs family-web" >&2
fi

echo
echo "== اكتمل التثبيت =="
echo "لعرض كلمة مرور المدير الأولية (تظهر مرة واحدة):"
echo "  ${COMPOSE[*]} logs family-web | grep -A4 'حساب المدير'"
echo "الرابط: http://$(getenv APP_BIND_IP):$(getenv APP_PORT)"
