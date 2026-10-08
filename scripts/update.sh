#!/usr/bin/env bash
# تحديث آمن: نسخة احتياطية -> وسم الصورة السابقة -> بناء -> هجرة -> إعادة تشغيل -> فحص صحة.
#
# وضع النسخ المتعددة (compose.instance.yaml): الصورة المثبّتة APP_IMAGE مشتركة غالبًا بين عائلات،
# فلا نبني فوق وسم موجود أبدًا؛ نبني وسمًا فريدًا (<صورة>:<commit>) ونطبع سطر APP_IMAGE=
# الذي يجب على المشغّل وضعه في .env، ونحفظ السابقة بوسم خاص بالعائلة (prev-<INSTANCE_NAME>).
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib-compose.sh
source scripts/lib-compose.sh

echo "[update] المشروع: ${PROJECT_NAME} (النسخة: ${EFFECTIVE_INSTANCE}) — الصورة: ${APP_IMAGE_VALUE}"
IMAGE_BASE="${APP_IMAGE_VALUE%:*}"
APP_BUILD_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
APP_BUILD_DATE="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
export APP_BUILD_COMMIT APP_BUILD_DATE

if is_instance_mode; then
  NEW_IMAGE="${IMAGE_BASE}:${APP_BUILD_COMMIT}"
  PREV_TAG="${IMAGE_BASE}:prev-${INSTANCE_NAME}"
  if [ "${NEW_IMAGE}" = "${APP_IMAGE_VALUE}" ] || docker image inspect "${NEW_IMAGE}" >/dev/null 2>&1; then
    echo "[update] الوسم ${NEW_IMAGE} موجود مسبقًا وقد تستعمله عائلات أخرى — لن أبني فوقه." >&2
    echo "[update] اضبط APP_IMAGE=${NEW_IMAGE} في .env إن أردت استعماله كما هو، أو اعمل commit جديدًا، أو احذفه صراحةً بـ docker rmi." >&2
    exit 1
  fi
else
  NEW_IMAGE="${APP_IMAGE_VALUE}"
  PREV_TAG="${IMAGE_BASE}:prev"
fi

echo "[update] 1/5 نسخة احتياطية قبل التحديث..."
if ! backup_now; then
  echo "[update] فشلت النسخة الاحتياطية — أُلغي التحديث. أصلح السبب ثم أعد المحاولة." >&2
  exit 1
fi

echo "[update] 2/5 حفظ الصورة الحالية (${PREV_TAG}) ثم بناء ${NEW_IMAGE}..."
if docker image inspect "${APP_IMAGE_VALUE}" >/dev/null 2>&1; then
  docker tag "${APP_IMAGE_VALUE}" "${PREV_TAG}"
fi
# في وضع النسخ المتعددة نبني الوسم الفريد (compose يقرأ APP_IMAGE من البيئة قبل .env)
export APP_IMAGE="${NEW_IMAGE}"
"${COMPOSE[@]}" build family-web

ensure_age_backup_image || { echo "[update] فشل تجهيز صورة النسخ — لم يُعاد تشغيل الخدمات." >&2; exit 1; }
echo "[update] 3/5 تطبيق الهجرات وإعادة التشغيل..."
# entrypoint يطبّق migrate deploy تلقائيًا عند الإقلاع. family-backup يُعاد إنشاؤه أيضًا
# ليأخذ أي بيئة جديدة (INSTANCE_NAME...) ويبدأ إن كان متوقفًا.
"${COMPOSE[@]}" up -d family-web family-backup

echo "[update] 4/5 انتظار الصحة..."
ok=0
wait_healthy family-web 30 && ok=1

echo "[update] 5/5 النتيجة:"
"${COMPOSE[@]}" ps
if [ "${ok}" -eq 1 ]; then
  echo "[update] التحديث ناجح."
  if is_instance_mode; then
    echo "[update] ثبّت الصورة الجديدة لهذه العائلة — ضع هذا السطر في .env (وإلا عاد أي up لاحق للصورة القديمة):"
    echo "  APP_IMAGE=${NEW_IMAGE}"
  fi
else
  echo "[update] لم تصل الحاوية إلى healthy. للتراجع:" >&2
  echo "  ${COMPOSE[*]} logs family-web   # لمعرفة السبب" >&2
  echo "  # عودة للصورة السابقة: APP_IMAGE=${PREV_TAG} ${COMPOSE[*]} up -d --no-build family-web" >&2
  echo "  # (إن غيّرت الهجرات المخطط) استعد آخر نسخة: ./scripts/restore.sh storage/backups/<آخر ملف>.tar.gz" >&2
  exit 1
fi
