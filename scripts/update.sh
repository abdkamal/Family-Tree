#!/usr/bin/env bash
# تحديث آمن: نسخة احتياطية -> بناء -> هجرة -> إعادة تشغيل -> فحص صحة.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "[update] 1/5 نسخة احتياطية قبل التحديث..."
docker compose exec -T family-backup bash /usr/local/bin/backup.sh || \
  echo "[update] تحذير: تعذّرت النسخة الاحتياطية (تابع بحذر)"

echo "[update] 2/5 بناء الصورة الجديدة..."
docker compose build family-web

echo "[update] 3/5 تطبيق الهجرات وإعادة التشغيل..."
# entrypoint يطبّق migrate deploy تلقائيًا عند الإقلاع
docker compose up -d family-web

echo "[update] 4/5 انتظار الصحة..."
ok=0
for i in $(seq 1 30); do
  if docker compose ps family-web | grep -q "healthy"; then ok=1; break; fi
  sleep 3
done

echo "[update] 5/5 النتيجة:"
docker compose ps
if [ "${ok}" -eq 1 ]; then
  echo "[update] التحديث ناجح."
else
  echo "[update] لم تصل الحاوية إلى healthy. للتراجع:" >&2
  echo "  docker compose logs family-web   # لمعرفة السبب" >&2
  echo "  # استعد آخر نسخة: ./scripts/restore.sh storage/backups/<آخر ملف>.tar.gz" >&2
  exit 1
fi
