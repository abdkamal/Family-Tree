#!/usr/bin/env bash
# استعادة نسخة احتياطية. يُشغَّل من مضيف المشروع (يحتاج docker compose).
# الاستخدام: ./scripts/restore.sh [--force-instance] /path/to/family-tree-....tar.gz[.age]
#
# تحذير: هذا يستبدل بيانات قاعدة البيانات والوسائط الحالية. لا تُشغّله على
# الإنتاج إلا بقصد. يستهدف مشروع compose الخاص بهذا المجلد فقط، ويطلب كتابة
# اسم النسخة (العائلة) للتأكيد، ويأخذ نسخة أمان إلزامية ويوقف الكاتبين أثناء الاستعادة.
set -euo pipefail

FORCE_INSTANCE=0
ARCHIVE_ARG=""
for arg in "$@"; do
  case "${arg}" in
    --force-instance) FORCE_INSTANCE=1 ;;
    *) ARCHIVE_ARG="${arg}" ;;
  esac
done

if [ -z "${ARCHIVE_ARG}" ] || [ ! -f "${ARCHIVE_ARG}" ]; then
  echo "الاستخدام: $0 [--force-instance] <archive.tar.gz أو archive.tar.gz.age>" >&2
  exit 1
fi
# مسار مطلق قبل الانتقال لجذر المشروع (المسار النسبي كان يُفحص من مجلد آخر)
ARCHIVE="$(realpath "${ARCHIVE_ARG}")"

cd "$(dirname "$0")/.."
# shellcheck source=scripts/lib-compose.sh
source scripts/lib-compose.sh
DB_SERVICE="family-db"
BACKUP_SERVICE="family-backup"
WEB_SERVICE="family-web"

DB="$(getenv POSTGRES_DB)"; DB="${DB:-familytree}"
POSTGRES_USER="$(getenv POSTGRES_USER)"; POSTGRES_USER="${POSTGRES_USER:-familytree}"

WORK="$(mktemp -d)"
STOPPED=0
cleanup() {
  rm -rf -- "${WORK}"
  # إن توقّفت الخدمات أثناء الاستعادة نعيد تشغيلها حتى عند الفشل
  if [ "${STOPPED}" -eq 1 ]; then
    echo "[restore] إعادة تشغيل الخدمات..."
    "${COMPOSE[@]}" up -d --no-build "${BACKUP_SERVICE}" "${WEB_SERVICE}" || true
  fi
}
trap cleanup EXIT

echo "[restore] extracting archive..."
case "${ARCHIVE}" in
  *.tar.gz.age)
    ident="${BACKUP_AGE_IDENTITY:-}"
    if [ -z "${ident}" ] || [ ! -f "${ident}" ]; then
      echo "[restore] النسخة مشفّرة. عيّن BACKUP_AGE_IDENTITY لمسار المفتاح الخاص خارج مجلد النسخة (لا يُحفظ على الـ VPS)." >&2
      exit 1
    fi
    ident="$(realpath "${ident}")"
    here="$(realpath .)"
    case "${ident}" in
      "${here}"/*)
        echo "[restore] المفتاح الخاص داخل مجلد النسخة. انقله خارجها ولا تتركه على الخادم." >&2
        exit 1
        ;;
    esac
    if command -v age >/dev/null 2>&1; then
      age -d -i "${ident}" -- "${ARCHIVE}" | tar xz -C "${WORK}"
    else
      image="$(getenv BACKUP_IMAGE)"
      if [ -z "${image}" ]; then image="${BACKUP_IMAGE:-family-tree-backup:17}"; fi
      docker run --rm -i --entrypoint age -v "${ident}:/run/age/key:ro" "${image}" -d -i /run/age/key < "${ARCHIVE}" | tar xz -C "${WORK}"
    fi
    ;;
  *.tar.gz)
    tar xzf "${ARCHIVE}" -C "${WORK}"
    ;;
  *)
    echo "[restore] الامتداد يجب أن يكون .tar.gz أو .tar.gz.age" >&2
    exit 1
    ;;
esac
DIR="$(find "${WORK}" -maxdepth 1 -type d -name 'family-tree-*' | head -n1)"
if [ -z "${DIR}" ]; then echo "[restore] أرشيف غير صالح" >&2; exit 1; fi

echo "[restore] verifying checksums..."
( cd "${DIR}" && sha256sum -c checksums.sha256 )

# النسخة المسجّلة في manifest يجب أن تطابق هذه النسخة (يمنع الاستعادة فوق عائلة أخرى)
ARCHIVE_INSTANCE="$(sed -n 's/.*"instance": *"\([^"]*\)".*/\1/p' "${DIR}/manifest.json" | head -n1)"
ARCHIVE_INSTANCE="${ARCHIVE_INSTANCE:-family}"
if [ "${ARCHIVE_INSTANCE}" != "${EFFECTIVE_INSTANCE}" ]; then
  echo "[restore] النسخة الاحتياطية تخصّ '${ARCHIVE_INSTANCE}' بينما هذا المجلد للنسخة '${EFFECTIVE_INSTANCE}'." >&2
  if [ "${FORCE_INSTANCE}" -ne 1 ]; then
    echo "[restore] رُفضت الاستعادة. أضف --force-instance إن كنت متأكدًا." >&2
    exit 1
  fi
  echo "[restore] --force-instance: المتابعة رغم الاختلاف."
fi

DB_CONTAINER="$("${COMPOSE[@]}" ps -q "${DB_SERVICE}" | head -n1)"
if [ -z "${DB_CONTAINER}" ]; then
  echo "[restore] خدمة قاعدة البيانات غير شغّالة في المشروع '${PROJECT_NAME}'." >&2
  exit 1
fi
echo "[restore] الهدف: مشروع '${PROJECT_NAME}' — حاوية قاعدة البيانات $(docker inspect -f '{{.Name}}' "${DB_CONTAINER}" | sed 's#^/##') — قاعدة '${DB}'"
echo "[restore] سيتم استبدال البيانات الحالية بالكامل."
read -r -p "اكتب اسم النسخة '${EFFECTIVE_INSTANCE}' للتأكيد: " CONFIRM
if [ "${CONFIRM}" != "${EFFECTIVE_INSTANCE}" ]; then echo "أُلغيت العملية."; exit 1; fi

echo "[restore] taking pre-restore safety backup (إلزامية)..."
if ! backup_now; then
  echo "[restore] تعذّرت نسخة الأمان — أُلغيت الاستعادة ولم يُمسّ شيء." >&2
  exit 1
fi

echo "[restore] stopping web and backup services..."
"${COMPOSE[@]}" stop "${WEB_SERVICE}" "${BACKUP_SERVICE}"
STOPPED=1

echo "[restore] restoring database (single transaction)..."
# معاملة واحدة وتوقّف عند أول خطأ: الفشل لا يترك قاعدة نصف مستعادة
"${COMPOSE[@]}" exec -T "${DB_SERVICE}" \
  pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error \
  -U "${POSTGRES_USER}" -d "${DB}" < "${DIR}/database.dump"

echo "[restore] restoring media..."
mkdir -p ./storage/uploads
tar xzf "${DIR}/uploads.tar.gz" -C ./storage/uploads

echo "[restore] restarting services..."
"${COMPOSE[@]}" up -d --no-build "${BACKUP_SERVICE}" "${WEB_SERVICE}"
STOPPED=0

echo "[restore] done."
