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
WORK="$(mktemp -d)"
STAGE="${WORK}/${NAME}"
FINAL="${BACKUP_ROOT}/${NAME}.tar.gz"
TMP_FINAL="${BACKUP_ROOT}/.${NAME}.tar.gz.tmp"
# تنظيف عند أي خروج: لا يبقى أرشيف ناقص باسم صالح ولا مجلد عمل
trap 'rm -rf -- "${WORK}" "${TMP_FINAL}"' EXIT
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
# نكتب باسم مؤقت ثم mv ذرّي: لا يظهر أرشيف مقطوع باسم نسخة صالحة
tar czf "${TMP_FINAL}" -C "${WORK}" "${NAME}"
mv -- "${TMP_FINAL}" "${FINAL}"

echo "[backup] applying tiered retention (all for ${RECENT_HOURS}h, then 1/day up to ${RETENTION} days, newest ${KEEP_MIN} always kept)..."
# نرتّب الأحدث أولًا: نُبقي كل ما هو أحدث من RECENT_HOURS، ثم أحدث نسخة لكل يوم،
# ونحذف ما فوق RETENTION يومًا، مع حماية أحدث KEEP_MIN نسخة دائمًا.
declare -A kept_day=()
now="$(date +%s)"
idx=0
while read -r f; do
  [ -n "${f}" ] || continue
  idx=$((idx + 1))
  base="$(basename "${f}")"
  stamp="$(printf '%s' "${base}" | sed -n 's/.*\([0-9]\{4\}-[0-9]\{2\}-[0-9]\{2\}\)-\([0-9]\{2\}\)\([0-9]\{2\}\)\([0-9]\{2\}\)\.tar\.gz$/\1 \2:\3:\4/p')"
  [ -n "${stamp}" ] || continue
  day="${stamp%% *}"
  epoch="$(date -d "${stamp}" +%s 2>/dev/null || echo "${now}")"
  age=$(( now - epoch ))
  if [ "${idx}" -le "${KEEP_MIN}" ] || [ "${age}" -lt $(( RECENT_HOURS * 3600 )) ]; then
    kept_day["${day}"]=1
    continue
  fi
  if [ "${age}" -gt $(( RETENTION * 86400 )) ] || [ -n "${kept_day[${day}]:-}" ]; then
    rm -f -- "${f}" && echo "[backup] pruned ${base}"
  else
    kept_day["${day}"]=1
  fi
done < <(ls -1 "${BACKUP_ROOT}/${PREFIX}"-[0-9]*.tar.gz 2>/dev/null | sort -r) || true

# نسخ .ftbackup (تصدير/استيراد قاعدة البيانات من الواجهة) لا يحذفها أحد غيرنا
find "${BACKUP_ROOT}" -maxdepth 1 -type f -name '*.ftbackup' -mtime "+${RETENTION}" -print -delete 2>/dev/null || true

echo "[backup] done: ${FINAL}"
