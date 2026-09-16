# دليل التشغيل والصيانة

جميع الأوامر تُنفَّذ من جذر المشروع (حيث `compose.yaml`).

## الحالة والسجلات

```bash
docker compose ps
docker compose logs -f family-web
docker compose logs -f family-db
docker compose logs -f family-backup
```

## التشغيل والإيقاف

```bash
docker compose up -d
docker compose restart family-web
docker compose stop
docker compose down            # يوقف ويزيل الحاويات (يبقي الـ volume)
```

> `docker compose down -v` يحذف قاعدة البيانات (الـ volume). لا تستخدمه إلا بقصد.

## الصحة

```bash
curl -s http://127.0.0.1:${APP_PORT:-8090}/api/health
# {"status":"ok","version":"1.2.0","commit":"abcdef1","buildDate":"...","db":true}
```

## النسخ الاحتياطي

```bash
# نسخة فورية
docker compose exec family-backup bash /usr/local/bin/backup.sh

# عرض النُسخ
ls -lh storage/backups/
```

- تلقائيًا: يوميًا عند `BACKUP_TIME` (افتراضي 02:00) بتوقيت `APP_TIMEZONE`.
- الاحتفاظ: `BACKUP_RETENTION_DAYS` (افتراضي 30 يومًا).
- كل نسخة أرشيف `.tar.gz` يحوي: `database.dump` (pg_dump -Fc)، `uploads.tar.gz`،
  `manifest.json`، و`checksums.sha256`.

### على الـ VPS: نسخة عند التغيير + نسخة خارج الـ VPS

- `compose.vps.yaml` يشغّل `family-backup` بسكربت `scripts/backup-on-change.sh`: يفحص كل
  10 دقائق (`BACKUP_CHECK_INTERVAL_SECONDS`) بصمة البيانات والصور، ولا يأخذ نسخة إلا عند
  تغيّرها (الجلسات وعدّاد محاولات الدخول مستثناة). فحص يدوي واحد:
  `docker exec -e BACKUP_CHECK_ONCE=1 family-backup bash /usr/local/bin/backup-on-change.sh`
- الاحتفاظ يُبقي دائمًا أحدث `BACKUP_KEEP_MIN` نسخة (افتراضيًا 10) مهما طال عدم التغيير.
- السيرفر المحلي يسحب النسخ الجديدة كل 15 دقيقة عبر `family-offsite-backup.timer`
  (`scripts/pull-offsite-backups.sh`) إلى `/opt/family-tree-offsite/backups`، ويتحقّق من
  checksums كل نسخة. مفتاحه على الـ VPS مقيَّد بـ `scripts/backup-serve.sh` (قراءة فقط).
  الحالة: `systemctl list-timers family-offsite-backup.timer` و
  `journalctl -u family-offsite-backup.service`.

### عدة عائلات على نفس الـ VPS

كل عائلة مشروع مستقل في مجلد خاص (`/opt/family-tree`, `/opt/family-tree-2`, …) مع `.env` يحدد
`INSTANCE_NAME` و`APP_PORT` (منفذ محلي فريد على 127.0.0.1) و`APP_DOMAIN` و`APP_IMAGE`
(صورة مثبّتة مثل `family-tree-web:v1.3.0`) وأسرار خاصة. التشغيل/التحديث من مجلد العائلة:

```bash
docker compose -f compose.yaml -f compose.instance.yaml up -d --no-build
```

- الحاويات والشبكة وقاعدة البيانات تُسمّى `${INSTANCE_NAME}-web/-db/-backup` و`${INSTANCE_NAME}_net`
  و`${INSTANCE_NAME}_db_data`؛ `INSTANCE_NAME=family` يطابق أسماء النسخة الأصلية.
- HTTPS لكل العائلات من وكيل واحد في `/opt/edge` (نسخة من `deploy/vps/edge/compose.yaml` +
  `Caddyfile` مبني على `Caddyfile.example`). لإضافة عائلة: أضف كتلة نطاقها موجّهة إلى
  `${INSTANCE_NAME}-app:3000` ثم `docker compose restart` داخل `/opt/edge`.
- عند فك أرشيف الكود كـ root استخدم `--exclude=storage` ثم
  `chown -R 1001:1001 storage/uploads storage/backups`، وإلا فشل التصدير ورفع الصور (EACCES).

## الاستعادة

```bash
bash scripts/restore.sh storage/backups/family-tree-YYYY-MM-DD-HHMMSS.tar.gz
```

يتحقّق من checksums، يأخذ نسخة أمان قبل الاستعادة، ثم يطلب كتابة `RESTORE` للتأكيد.

### اختبار الاستعادة خارج الإنتاج

أنشئ نسخة اختبار (قاعدة بيانات منفصلة) واستعد فيها ثم احذفها — لا تختبر على
قاعدة الإنتاج. راجع سكربت `scripts/restore.sh` ووجّهه إلى مشروع compose اختباري.

## التحديث

```bash
bash scripts/update.sh
```

Workflow: نسخة احتياطية → بناء → هجرة (تلقائيًا عند الإقلاع) → إعادة تشغيل → فحص صحة.
عند الفشل: راجع السجلات، وللتراجع استعد آخر نسخة عبر `restore.sh`.

## الهجرات

تُطبَّق تلقائيًا عند إقلاع `family-web` عبر `prisma migrate deploy`. لتطبيقها يدويًا:

```bash
docker compose exec family-web npx prisma migrate deploy
```

## التخزين الدائم

| المسار | المحتوى |
|---|---|
| `family_db_data` (volume) | بيانات PostgreSQL |
| `./storage/uploads` | صور الأشخاص |
| `./storage/backups` | النُسخ الاحتياطية |

## استكشاف الأخطاء

- `family-web` غير صحّي: `docker compose logs family-web` (تحقّق من `DATABASE_URL`).
- قاعدة البيانات لا تُقلع: `docker compose logs family-db`.
- إعادة بناء نظيفة: `docker compose build --no-cache family-web && docker compose up -d`.
