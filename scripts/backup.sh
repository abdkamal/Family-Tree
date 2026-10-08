#!/usr/bin/env bash
# نسخة احتياطية واحدة: قاعدة البيانات + الوسائط + manifest + checksums.
# يعمل داخل حاوية family-backup (postgres:17) حيث تتوفر pg_dump ومتغيّرات PG*.
set -euo pipefail
# النسخ تحوي بيانات شخصية: قراءة المالك فقط
umask 077

BACKUP_ROOT="${BACKUP_ROOT:-/data/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/data/uploads}"
DB="${POSTGRES_DB:-familytree}"
RETENTION="${BACKUP_RETENTION_DAYS:-30}"
KEEP_MIN="${BACKUP_KEEP_MIN:-10}"
RECENT_HOURS="${BACKUP_KEEP_ALL_HOURS:-48}"
VERSION="${APP_VERSION:-1.0.0}"
INSTANCE="${INSTANCE_NAME:-family}"

TS="$(date +%Y-%m-%d-%H%M%S)"
# النسخة الأصلية (family) بلا اسم في الأرشيف للتوافق؛ غيرها يُدرج اسمه
if [ "${INSTANCE}" = "family" ]; then PREFIX="family-tree"; else PREFIX="family-tree-${INSTANCE}"; fi
NAME="${PREFIX}-${TS}"
WORK=""
STAGE=""
TMP_FINAL=""
TMP_SHA=""
cleanup() {
  # آخر أمر في الفخ كان يُعيد 1 عندما يكون TMP_SHA فارغًا، فيفشل كل نسخ ناجح.
  local rc=$?
  if [ -n "${WORK:-}" ]; then rm -rf -- "${WORK}" || true; fi
  if [ -n "${TMP_FINAL}" ]; then rm -f -- "${TMP_FINAL}" || true; fi
  if [ -n "${TMP_SHA}" ]; then rm -f -- "${TMP_SHA}" || true; fi
  exit "${rc}"
}
trap cleanup EXIT

RECIPIENTS=()
add_recipient() {
  local key="$1"
  case "${key}" in
    age1*) RECIPIENTS+=("${key}") ;;
    "") ;;
    *) echo "[backup] مفتاح age عام غير صالح" >&2; exit 1 ;;
  esac
}
if [ -n "${BACKUP_AGE_RECIPIENTS_FILE:-}" ]; then
  [ -f "${BACKUP_AGE_RECIPIENTS_FILE}" ] || { echo "[backup] ملف المستلمين غير موجود" >&2; exit 1; }
  while IFS= read -r line || [ -n "${line}" ]; do
    line="${line%%#*}"
    line="$(printf '%s' "${line}" | tr -d '[:space:]')"
    add_recipient "${line}"
  done < "${BACKUP_AGE_RECIPIENTS_FILE}"
fi
if [ -n "${BACKUP_AGE_RECIPIENTS:-}" ]; then
  raw="${BACKUP_AGE_RECIPIENTS//,/ }"
  # المفاتيح بلا مسافات؛ التقسيم على المسافة والفاصلة فقط
  # shellcheck disable=SC2086
  for key in ${raw}; do add_recipient "${key}"; done
fi
if [ -n "${BACKUP_AGE_RECIPIENTS:-}" ] || [ -n "${BACKUP_AGE_RECIPIENTS_FILE:-}" ]; then
  if [ "${#RECIPIENTS[@]}" -eq 0 ]; then
    echo "[backup] طُلب التشفير ولم يُوجد أي مفتاح age عام. لن يُكتب أرشيف واضح." >&2
    exit 1
  fi
fi

if [ "${#RECIPIENTS[@]}" -gt 0 ]; then
  STAGE_ROOT="${BACKUP_STAGE_ROOT:-/tmp}"
  mkdir -p "${STAGE_ROOT}"
  find "${STAGE_ROOT}" -mindepth 1 -maxdepth 1 -type d -name 'ftbackup.*' -mtime +0 -exec rm -rf {} +
  WORK="$(mktemp -d "${STAGE_ROOT}/ftbackup.XXXXXX")"
else
  WORK="$(mktemp -d)"
fi
STAGE="${WORK}/${NAME}"
mkdir -p "${STAGE}" "${BACKUP_ROOT}"

echo "[backup] dumping database '${DB}'..."
pg_dump -Fc -d "${DB}" -f "${STAGE}/database.dump"

echo "[backup] archiving uploaded media..."
if [ -d "${UPLOADS_DIR}" ] && [ -n "$(ls -A "${UPLOADS_DIR}" 2>/dev/null || true)" ]; then
  tar czf "${STAGE}/uploads.tar.gz" -C "${UPLOADS_DIR}" .
else
  tar czf "${STAGE}/uploads.tar.gz" -T /dev/null
fi

# عدّ سريع للأشخاص (معلومة في manifest، لا بيانات حساسة)
PERSON_COUNT="$(psql -d "${DB}" -tAc 'SELECT count(*) FROM "Person";' 2>/dev/null || echo "unknown")"

cat > "${STAGE}/manifest.json" <<EOF
{
  "app": "family-tree",
  "instance": "${INSTANCE}",
  "version": "${VERSION}",
  "created_at": "$(date -Iseconds)",
  "database": "${DB}",
  "person_count": "${PERSON_COUNT}",
  "postgres_major": 17,
  "format": "pg_dump -Fc"
}
EOF

echo "[backup] computing checksums..."
( cd "${STAGE}" && sha256sum database.dump uploads.tar.gz manifest.json > checksums.sha256 )

echo "[backup] packaging archive..."
# نكتب باسم مؤقت ثم mv ذرّي: لا يظهر أرشيف مقطوع باسم نسخة صالحة.
# مع age يُبثّ tar إلى age مباشرة فلا يبقى أرشيف واضح على القرص.
if [ "${#RECIPIENTS[@]}" -gt 0 ]; then
  command -v age >/dev/null 2>&1 || { echo "[backup] age غير مثبت في صورة النسخ" >&2; exit 1; }
  FINAL="${BACKUP_ROOT}/${NAME}.tar.gz.age"
  TMP_FINAL="${BACKUP_ROOT}/.${NAME}.tar.gz.age.tmp"
  TMP_SHA="${BACKUP_ROOT}/.${NAME}.tar.gz.age.sha256.tmp"
  SHA_FINAL="${FINAL}.sha256"
  age_args=()
  for key in "${RECIPIENTS[@]}"; do age_args+=(-r "${key}"); done
  tar czf - -C "${WORK}" "${NAME}" | age "${age_args[@]}" -o "${TMP_FINAL}"
  hash="$(sha256sum "${TMP_FINAL}" | awk '{print $1}')"
  printf '%s  %s\n' "${hash}" "$(basename "${FINAL}")" > "${TMP_SHA}"
  mv -- "${TMP_FINAL}" "${FINAL}"
  TMP_FINAL=""
  mv -- "${TMP_SHA}" "${SHA_FINAL}"
  TMP_SHA=""
  chmod 600 "${FINAL}" "${SHA_FINAL}"
else
  echo "[backup] warning: BACKUP_AGE_RECIPIENTS غير مضبوط — الأرشيف غير مشفّر (0600)." >&2
  FINAL="${BACKUP_ROOT}/${NAME}.tar.gz"
  TMP_FINAL="${BACKUP_ROOT}/.${NAME}.tar.gz.tmp"
  tar czf "${TMP_FINAL}" -C "${WORK}" "${NAME}"
  mv -- "${TMP_FINAL}" "${FINAL}"
  TMP_FINAL=""
  chmod 600 "${FINAL}"
fi

echo "[backup] applying tiered retention (all for ${RECENT_HOURS}h, then 1/day up to ${RETENTION} days, newest ${KEEP_MIN} always kept)..."
# نرتّب الأحدث أولًا: نُبقي كل ما هو أحدث من RECENT_HOURS، ثم أحدث نسخة لكل يوم،
# ونحذف ما فوق RETENTION يومًا، مع حماية أحدث KEEP_MIN نسخة دائمًا.
declare -A kept_day=()
now="$(date +%s)"
idx=0
while IFS= read -r f; do
  [ -n "${f}" ] || continue
  idx=$((idx + 1))
  base="$(basename "${f}")"
  plain="${base%.age}"
  stamp="$(printf '%s' "${plain}" | sed -n 's/.*\([0-9]\{4\}-[0-9]\{2\}-[0-9]\{2\}\)-\([0-9]\{2\}\)\([0-9]\{2\}\)\([0-9]\{2\}\)\.tar\.gz$/\1 \2:\3:\4/p')"
  [ -n "${stamp}" ] || continue
  day="${stamp%% *}"
  epoch="$(date -d "${stamp}" +%s 2>/dev/null || echo "${now}")"
  age=$(( now - epoch ))
  if [ "${idx}" -le "${KEEP_MIN}" ] || [ "${age}" -lt $(( RECENT_HOURS * 3600 )) ]; then
    kept_day["${day}"]=1
    continue
  fi
  if [ "${age}" -gt $(( RETENTION * 86400 )) ] || [ -n "${kept_day[${day}]:-}" ]; then
    rm -f -- "${f}" "${f}.sha256" && echo "[backup] pruned ${base}"
  else
    kept_day["${day}"]=1
  fi
done < <(find "${BACKUP_ROOT}" -maxdepth 1 -type f \( -name "${PREFIX}-[0-9]*.tar.gz" -o -name "${PREFIX}-[0-9]*.tar.gz.age" \) | sort -r) || true

# نسخ .ftbackup (تصدير/استيراد قاعدة البيانات من الواجهة) لا يحذفها أحد غيرنا
find "${BACKUP_ROOT}" -maxdepth 1 -type f -name '*.ftbackup' -mtime "+${RETENTION}" -print -delete 2>/dev/null || true

echo "[backup] done: ${FINAL}"
