#!/usr/bin/env bash
# مجدول بسيط: ينفّذ backup.sh يوميًا عند BACKUP_TIME (HH:MM بتوقيت الحاوية).
# الحساب بالثواني من منتصف الليل المحلي (بلا date -d): ساعة الصيف التي تقفز فوق
# 02:00 لم تعد تُسقط الحلقة؛ في أسوأ الأحوال تنزاح النسخة ساعة واحدة في ذلك اليوم.
set -euo pipefail

BACKUP_TIME="${BACKUP_TIME:-02:00}"
case "${BACKUP_TIME}" in
  [0-2][0-9]:[0-5][0-9]) ;;
  *) echo "[backup-loop] BACKUP_TIME غير صالح '${BACKUP_TIME}' (المتوقع HH:MM)" >&2; exit 1 ;;
esac
target_sod=$(( 10#${BACKUP_TIME%%:*} * 3600 + 10#${BACKUP_TIME##*:} * 60 ))
echo "[backup-loop] scheduled daily at ${BACKUP_TIME} (${TZ:-UTC})"

while true; do
  now_sod=$(( 10#$(date +%H) * 3600 + 10#$(date +%M) * 60 + 10#$(date +%S) ))
  sleep_secs=$(( target_sod - now_sod ))
  if [ "${sleep_secs}" -le 0 ]; then sleep_secs=$(( sleep_secs + 86400 )); fi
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
