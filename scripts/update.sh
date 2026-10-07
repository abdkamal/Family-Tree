#!/usr/bin/env bash
# تحديث آمن: نسخة احتياطية -> وسم الصورة السابقة -> بناء -> هجرة -> إعادة تشغيل -> فحص صحة.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib-compose.sh
source scripts/lib-compose.sh

echo "[update] المشروع: ${PROJECT_NAME} (النسخة: ${EFFECTIVE_INSTANCE}) — الصورة: ${APP_IMAGE_VALUE}"

echo "[update] 1/5 نسخة احتياطية قبل التحديث..."
if ! "${COMPOSE[@]}" exec -T family-backup bash /usr/local/bin/backup.sh; then
  echo "[update] فشلت النسخة الاحتياطية — أُلغي التحديث. أصلح السبب ثم أعد المحاولة." >&2
  exit 1
fi

echo "[update] 2/5 وسم الصورة الحالية :prev ثم بناء الجديدة..."
if docker image inspect "${APP_IMAGE_VALUE}" >/dev/null 2>&1; then
  docker tag "${APP_IMAGE_VALUE}" "${APP_IMAGE_VALUE%:*}:prev"
fi
# معلومات البناء تظهر في /api/health للمدير
APP_BUILD_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
APP_BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export APP_BUILD_COMMIT APP_BUILD_DATE
"${COMPOSE[@]}" build family-web

echo "[update] 3/5 تطبيق الهجرات وإعادة التشغيل..."
# entrypoint يطبّق migrate deploy تلقائيًا عند الإقلاع
"${COMPOSE[@]}" up -d family-web

echo "[update] 4/5 انتظار الصحة..."
ok=0
wait_healthy family-web 30 && ok=1

echo "[update] 5/5 النتيجة:"
"${COMPOSE[@]}" ps
if [ "${ok}" -eq 1 ]; then
  echo "[update] التحديث ناجح."
else
  echo "[update] لم تصل الحاوية إلى healthy. للتراجع:" >&2
  echo "  ${COMPOSE[*]} logs family-web   # لمعرفة السبب" >&2
  echo "  # عودة للصورة السابقة: docker tag ${APP_IMAGE_VALUE%:*}:prev ${APP_IMAGE_VALUE} && ${COMPOSE[*]} up -d --no-build family-web" >&2
  echo "  # (إن غيّرت الهجرات المخطط) استعد آخر نسخة: ./scripts/restore.sh storage/backups/<آخر ملف>.tar.gz" >&2
  exit 1
fi
