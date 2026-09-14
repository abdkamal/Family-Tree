#!/usr/bin/env bash
# نسخة احتياطية واحدة: قاعدة البيانات + الوسائط + manifest + checksums.
# يعمل داخل حاوية family-backup (postgres:17) حيث تتوفر pg_dump ومتغيّرات PG*.
set -euo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/data/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/data/uploads}"
DB="${POSTGRES_DB:-familytree}"
RETENTION="${BACKUP_RETENTION_DAYS:-30}"
VERSION="${APP_VERSION:-1.0.0}"

TS="$(date +%Y-%m-%d-%H%M%S)"
NAME="family-tree-${TS}"
WORK="$(mktemp -d)"
STAGE="${WORK}/${NAME}"
mkdir -p "${STAGE}"
mkdir -p "${BACKUP_ROOT}"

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
tar czf "${BACKUP_ROOT}/${NAME}.tar.gz" -C "${WORK}" "${NAME}"
rm -rf "${WORK}"

KEEP_MIN="${BACKUP_KEEP_MIN:-10}"
echo "[backup] applying retention (${RETENTION} days, always keeping newest ${KEEP_MIN})..."
# الأسماء مؤرّخة فتترتّب زمنيًا؛ نتجاوز أحدث KEEP_MIN نسخة ولا نحذف إلا الأقدم من مدة الاحتفاظ،
# حتى لا تُمحى كل النسخ إذا بقيت البيانات دون تغيير لفترة طويلة.
ls -1 "${BACKUP_ROOT}"/family-tree-*.tar.gz 2>/dev/null | sort -r | tail -n "+$((KEEP_MIN + 1))" | while read -r old; do
  if [ -n "$(find "${old}" -maxdepth 0 -mtime "+${RETENTION}" 2>/dev/null)" ]; then
    rm -f -- "${old}" && echo "${old}"
  fi
done || true

echo "[backup] done: ${BACKUP_ROOT}/${NAME}.tar.gz"
