#!/usr/bin/env bash
# استعادة نسخة احتياطية. يُشغَّل من مضيف المشروع (يحتاج docker compose).
# الاستخدام: ./scripts/restore.sh /path/to/family-tree-YYYY-....tar.gz
#
# تحذير: هذا يستبدل بيانات قاعدة البيانات والوسائط الحالية. لا تُشغّله على
# الإنتاج إلا بقصد. يأخذ نسخة أمان قبل الاستعادة ويطلب تأكيدًا صريحًا.
set -euo pipefail

ARCHIVE="${1:-}"
COMPOSE="docker compose"
DB_SERVICE="family-db"
BACKUP_SERVICE="family-backup"

if [ -z "${ARCHIVE}" ] || [ ! -f "${ARCHIVE}" ]; then
  echo "الاستخدام: $0 <archive.tar.gz>" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
getenv() { grep -E "^$1=" .env | head -n1 | cut -d= -f2- | sed 's/^"//;s/"$//'; }
DB="$(getenv POSTGRES_DB)"; DB="${DB:-familytree}"
POSTGRES_USER="$(getenv POSTGRES_USER)"; POSTGRES_USER="${POSTGRES_USER:-familytree}"

WORK="$(mktemp -d)"
echo "[restore] extracting archive..."
tar xzf "${ARCHIVE}" -C "${WORK}"
DIR="$(find "${WORK}" -maxdepth 1 -type d -name 'family-tree-*' | head -n1)"
if [ -z "${DIR}" ]; then echo "[restore] أرشيف غير صالح" >&2; exit 1; fi

echo "[restore] verifying checksums..."
( cd "${DIR}" && sha256sum -c checksums.sha256 )

echo "[restore] current data will be REPLACED for database '${DB}'."
read -r -p "اكتب 'RESTORE' للتأكيد: " CONFIRM
if [ "${CONFIRM}" != "RESTORE" ]; then echo "أُلغيت العملية."; exit 1; fi

echo "[restore] taking pre-restore safety backup..."
${COMPOSE} exec -T "${BACKUP_SERVICE}" bash /usr/local/bin/backup.sh || \
  echo "[restore] تحذير: تعذّرت نسخة الأمان (تابع بحذر)"

echo "[restore] restoring database..."
# نعيد إنشاء المخطط ثم نستعيد باستخدام pg_restore --clean
cat "${DIR}/database.dump" | ${COMPOSE} exec -T "${DB_SERVICE}" \
  pg_restore --clean --if-exists --no-owner -U "${POSTGRES_USER:-familytree}" -d "${DB}"

echo "[restore] restoring media..."
mkdir -p ./storage/uploads
tar xzf "${DIR}/uploads.tar.gz" -C ./storage/uploads

echo "[restore] restarting web..."
${COMPOSE} restart family-web || true

rm -rf "${WORK}"
echo "[restore] done."
