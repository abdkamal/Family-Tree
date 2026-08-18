#!/usr/bin/env bash
# مجدول بسيط: ينفّذ backup.sh يوميًا عند BACKUP_TIME (HH:MM بتوقيت الحاوية).
set -euo pipefail

BACKUP_TIME="${BACKUP_TIME:-02:00}"
echo "[backup-loop] scheduled daily at ${BACKUP_TIME} (${TZ:-UTC})"

while true; do
  now="$(date +%s)"
  target="$(date -d "today ${BACKUP_TIME}" +%s 2>/dev/null || date +%s)"
  if [ "${target}" -le "${now}" ]; then
    target="$(date -d "tomorrow ${BACKUP_TIME}" +%s)"
  fi
  sleep_secs=$(( target - now ))
  echo "[backup-loop] next backup in ${sleep_secs}s"
  sleep "${sleep_secs}"

  echo "[backup-loop] running backup..."
  if bash /usr/local/bin/backup.sh; then
    echo "[backup-loop] backup completed."
  else
    echo "[backup-loop] backup FAILED." >&2
  fi
  # حماية من التكرار المزدوج في نفس الدقيقة
  sleep 60
done
