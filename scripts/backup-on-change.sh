#!/usr/bin/env bash
# نسخ احتياطي عند التغيير فقط: يفحص البيانات دوريًا، ويشغّل backup.sh
# عندما تختلف "بصمة" البيانات عن آخر نسخة ناجحة.
# يعمل داخل حاوية family-backup (postgres:17) حيث تتوفر pg_dump/psql ومتغيّرات PG*.
set -uo pipefail

BACKUP_ROOT="${BACKUP_ROOT:-/data/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-/data/uploads}"
DB="${POSTGRES_DB:-familytree}"
INTERVAL="${BACKUP_CHECK_INTERVAL_SECONDS:-600}"
STATE="${BACKUP_ROOT}/.last-fingerprint"

# البصمة تشمل كل بيانات العائلة والصور، وتستثني ما يتغيّر دون تعديل حقيقي:
# - الجلسات (تتغيّر مع كل تسجيل دخول).
# - عدّاد محاولات الدخول/القفل في جدول المستخدمين (نأخذ الحقول المهمة فقط).
fingerprint() {
  {
    # stderr مكتوم: تحذير القيود الدائرية غير مهم هنا (الناتج للبصمة فقط، لا للاستعادة).
    # نحذف سطري \restrict/\unrestrict لأن pg_dump يضع فيهما رمزًا عشوائيًا في كل تشغيل.
    pg_dump -d "${DB}" --data-only --no-comments \
      --exclude-table-data='public."Session"' \
      --exclude-table-data='public."User"' 2>/dev/null | sed '/^\\\(un\)\?restrict /d' || return 1
    psql -d "${DB}" -tAc 'SELECT id, username, "passwordHash", role, "isActive", "mustChangePassword" FROM "User" ORDER BY id;' || return 1
    find "${UPLOADS_DIR}" -type f -printf '%P %s %T@\n' 2>/dev/null | sort
  } | sha256sum | cut -d' ' -f1
}

mkdir -p "${BACKUP_ROOT}"
echo "[backup-on-change] checking every ${INTERVAL}s"

while true; do
  if current="$(fingerprint)"; then
    last="$(cat "${STATE}" 2>/dev/null || true)"
    if [ "${current}" != "${last}" ]; then
      echo "[backup-on-change] data changed — running backup..."
      if bash /usr/local/bin/backup.sh; then
        echo "${current}" > "${STATE}"
        echo "[backup-on-change] backup completed."
      else
        echo "[backup-on-change] backup FAILED (will retry next check)." >&2
      fi
    fi
  else
    echo "[backup-on-change] could not read database (will retry)." >&2
  fi
  # BACKUP_CHECK_ONCE=1: فحص واحد ثم خروج (للتشغيل اليدوي والاختبار)
  [ "${BACKUP_CHECK_ONCE:-0}" = "1" ] && { echo "[backup-on-change] single check done."; exit 0; }
  sleep "${INTERVAL}"
done
