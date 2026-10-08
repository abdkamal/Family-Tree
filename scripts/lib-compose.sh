#!/usr/bin/env bash
# مكتبة مشتركة (تُحمَّل بـ source) لسكربتات install/update/restore.
# تفترض أن المجلد الحالي هو جذر المشروع. تحدّد أمر compose الصحيح:
#  - نسخة عائلة على VPS متعدد النسخ (compose.instance.yaml + INSTANCE_NAME في .env):
#    مشروع ${INSTANCE_NAME}-tree + ملفا compose + --env-file، فلا نلمس حاويات عائلة أخرى.
#  - غير ذلك: compose.yaml الافتراضي.

# يقرأ قيمة من .env (بلا طباعة أي سر؛ نستعملها لأسماء وإعدادات غير سرية فقط).
getenv() {
  [ -f .env ] || return 0
  grep -E "^$1=" .env | head -n1 | cut -d= -f2- | sed 's/^"//;s/"$//' || true
}

INSTANCE_NAME="$(getenv INSTANCE_NAME)"
COMPOSE=(docker compose)
PROJECT_NAME="family-tree"
if [ -f compose.instance.yaml ] && [ -n "${INSTANCE_NAME}" ]; then
  PROJECT_NAME="${INSTANCE_NAME}-tree"   # يطابق name: في compose.instance.yaml
  COMPOSE=(docker compose -p "${PROJECT_NAME}" --env-file .env -f compose.yaml -f compose.instance.yaml)
fi
# اسم النسخة كما يُسجَّل في manifest النسخ الاحتياطية ("family" للنسخة الأصلية)
EFFECTIVE_INSTANCE="${INSTANCE_NAME:-family}"

# الصورة التي ستُبنى/تعمل (APP_IMAGE في .env للنسخ المثبّتة)
APP_IMAGE_VALUE="$(getenv APP_IMAGE)"
APP_IMAGE_VALUE="${APP_IMAGE_VALUE:-family-tree-web:latest}"

# هل نحن في وضع النسخ المتعددة (صورة مثبّتة مشتركة بين عائلات)؟
is_instance_mode() { [ -f compose.instance.yaml ] && [ -n "${INSTANCE_NAME}" ]; }

# بلا age تبقى صورة postgres:17-bookworm (BACKUP_IMAGE غير مضبوط) فلا نبني.
# مع مفاتيح عامة: ابنِ Dockerfile.backup وسمًا مستقلًا إن لم يكن موجودًا، وثبّته في .env.
ensure_age_backup_image() {
  local recipients file image
  recipients="$(getenv BACKUP_AGE_RECIPIENTS)"
  file="$(getenv BACKUP_AGE_RECIPIENTS_FILE)"
  [ -n "${recipients}${file}" ] || return 0
  image="$(getenv BACKUP_IMAGE)"
  if [ -z "${image}" ] || [ "${image}" = "postgres:17-bookworm" ]; then
    image="family-tree-backup:17"
    if grep -qE '^BACKUP_IMAGE=' .env 2>/dev/null; then
      sed -i "s|^BACKUP_IMAGE=.*|BACKUP_IMAGE=${image}|" .env
    else
      echo "BACKUP_IMAGE=${image}" >> .env
    fi
    echo "[backup-image] BACKUP_IMAGE=${image}"
  fi
  if docker image inspect "${image}" >/dev/null 2>&1; then
    return 0
  fi
  echo "[backup-image] بناء ${image} من Dockerfile.backup (لا يُستبدل وسم postgres الرسمي)..."
  docker build -f Dockerfile.backup -t "${image}" .
}

service_running() {
  [ -n "$("${COMPOSE[@]}" ps -q --status running "$1" 2>/dev/null | head -n1)" ]
}

# نسخة احتياطية فورية: exec إن كانت الخدمة شغّالة، وإلا حاوية مؤقتة (--rm) بنفس البيئة
backup_now() {
  if service_running family-backup; then
    "${COMPOSE[@]}" exec -T family-backup bash /usr/local/bin/backup.sh
  else
    echo "[backup] خدمة family-backup متوقفة — تشغيل نسخة عبر حاوية مؤقتة..."
    "${COMPOSE[@]}" run --rm -T --no-deps --entrypoint bash family-backup /usr/local/bin/backup.sh
  fi
}

# حالة صحة خدمة بدقة (healthy فقط؛ "unhealthy" لا تطابق)
service_health() {
  local cid
  cid="$("${COMPOSE[@]}" ps -q "$1" 2>/dev/null | head -n1)"
  [ -n "${cid}" ] || { echo "missing"; return 0; }
  docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "${cid}" 2>/dev/null || echo "unknown"
}

wait_healthy() {  # wait_healthy <service> [attempts]
  local i
  for i in $(seq 1 "${2:-30}"); do
    [ "$(service_health "$1")" = "healthy" ] && return 0
    sleep 3
  done
  return 1
}
