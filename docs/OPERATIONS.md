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

> **عدة عائلات (compose.instance.yaml):** كل أمر `docker compose` أدناه يجب أن يستهدف مشروع
> العائلة. استعمل `-p "${INSTANCE_NAME}-tree" --env-file .env -f compose.yaml -f compose.instance.yaml`
> (أو ضع `COMPOSE_FILE=compose.yaml:compose.instance.yaml` في `.env` مع `-p`). سكربتات
> `install.sh` و`update.sh` و`restore.sh` تفعل ذلك تلقائيًا وتحترم `APP_IMAGE`.

## الصحة

```bash
curl -s http://127.0.0.1:${APP_PORT:-8090}/api/health
# {"status":"ok","db":true}   (الإصدار/commit/buildDate تظهر للمدير المسجَّل فقط)
```

في وضع النسخ المتعددة لا يُنشَر منفذ على المضيف؛ افحص من داخل الحاوية أو عبر النطاق:

```bash
docker compose -p "${INSTANCE_NAME}-tree" --env-file .env -f compose.yaml -f compose.instance.yaml \
  exec family-web wget -qO- http://127.0.0.1:3000/api/health
curl -s https://<نطاق-العائلة>/api/health
```

حدود الذاكرة الافتراضية: الويب `1g` (`WEB_MEM_LIMIT`)، قاعدة البيانات `256m`، النسخ `256m`. استيراد/تصدير
`.ftbackup` (حتى 100MB) وملفات Excel الكبيرة تُحمَّل في الذاكرة، فلا تخفض حد الويب دون اختبار.

## نموذج تحديث بيانات العائلة

- الفتح والإغلاق من الواجهة: حساب مدير ← **الإعدادات ← نموذج العائلة**. الإغلاق يعيد صفحة «التحديثات مغلقة حاليًا» ويرفض واجهات `/api/public/form` حتى لو بقيت جلسة تحقق.
- الرابط الذي يُشارك: `https://<نطاق-العائلة>/update` (يظهر في التبويب نفسه مع زر نسخ). لا يحتاج الزائر حسابًا.
- المراجعة: **طلبات التحديث** في شريط المدير. الاعتماد يمر بدوال الشجرة نفسها (تعديل، إضافة ابن، إضافة زوج، صورة) داخل معاملة واحدة. الرفض يحذف الصورة المعلّقة.
- طلب تسجيل فرد جديد لم يُطابق أبًا، أو حُذف أبوه بعد المطابقة، لا يُعتمد لاحقًا. ارفض الطلب واطلب إعادة الإرسال بعد إضافة الأب.
- جلسات التحقق تنتهي بعد 30 دقيقة. الصور والجلسات الأقدم من 30 يومًا تُنظَّف عند استخدام النموذج أو قائمة الطلبات.
- من ينقصه رقم هوية أو تاريخ ميلاد أو اسم أم لا يمر من التحقق. أكمل هذه الحقول من إدارة البيانات؛ العداد في تبويب النموذج.
- خلف وكيل (Caddy) اضبط `TRUST_PROXY=1`. بدونها لا يُعرف عنوان الزائر، فتشترك كل محاولات التحقق من النموذج في حد واحد وقد يُقفل النموذج للجميع معًا.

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
- ملف `.ftbackup` الصادر قبل نموذج العائلة يُستعاد: النموذج يبقى مغلقًا، ورسالة النموذج فارغة، ولا تُستورد طلبات تحديث.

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
docker compose -p "${INSTANCE_NAME}-tree" --env-file .env -f compose.yaml -f compose.instance.yaml up -d --no-build
```

- التطبيق لا ينشر منفذًا على المضيف في هذا الوضع (`ports: !reset []` — يتطلب Docker Compose ≥ 2.24)؛
  Caddy يصل إليه عبر شبكة `family_edge`.
- أسماء الأرشيفات تتضمن اسم العائلة (`family-tree-<instance>-<تاريخ>.tar.gz`، والنسخة الأصلية
  `family` بلا اسم) ويُسجَّل `instance` في `manifest.json`؛ `restore.sh` يرفض أرشيف عائلة أخرى
  إلا بـ `--force-instance`.

- الحاويات والشبكة وقاعدة البيانات تُسمّى `${INSTANCE_NAME}-web/-db/-backup` و`${INSTANCE_NAME}_net`
  و`${INSTANCE_NAME}_db_data`؛ `INSTANCE_NAME=family` يطابق أسماء النسخة الأصلية.
- HTTPS لكل العائلات من وكيل واحد في `/opt/edge` (نسخة من `deploy/vps/edge/compose.yaml` +
  `Caddyfile` مبني على `Caddyfile.example`). لإضافة عائلة: أضف كتلة نطاقها موجّهة إلى
  `${INSTANCE_NAME}-app:3000` ثم `docker compose restart` داخل `/opt/edge`.
- عند فك أرشيف الكود كـ root استخدم `--exclude=storage` ثم
  `chown -R 1001:1001 storage/uploads storage/backups`، وإلا فشل التصدير ورفع الصور (EACCES).

## أداة النسخ `ftctl`

`bash scripts/ftctl` تدير عدة نسخ على مضيف واحد. تحتاج `python3` (أو `node` إن غاب) و`docker compose` و`flock`.
السجل الافتراضي `/opt/ftctl/instances.json` (أو `FTCTL_REGISTRY`) والمجلدات تحت `/opt/ftctl/instances` (أو `FTCTL_ROOT`). السجل يحفظ الاسم والمجلد والنطاق والمشروع والصورة والحالة ووقت الإنشاء وآخر نسخة، بلا أسرار ولا أسماء أشخاص. هذه المسارات خارج مجلد العائلة الأولى حتى لا يمسح حذفٌ نهائي السجل أو `/opt/family-tree`.
الكتابة ذرّية تحت `flock`. كل استدعاء لـ Docker Compose صريح:

```bash
docker compose --project-directory <dir> --env-file <dir>/.env -p <name>-tree -f <dir>/compose.yaml -f <dir>/compose.instance.yaml
```

`--dry-run` يطبع ما سيُلمس ولا يشغّل docker ولا يكتب ملفات. الأوامر الهدّامة تطبع الهدف قبل التنفيذ. `destroy` يطلب كتابة الاسم مرة، و`destroy --purge` مرتين (يمكن تمريرهما عبر stdin). رموز الخروج: 0 نجاح، 2 استعمال أو اسم غير صالح، 3 النسخة غير مسجّلة أو لن تُمس، 4 رُفض التأكيد، 5 فشل العملية.

| أمر | الأثر |
|---|---|
| `list` | اسم، نطاق، صورة، صحة الويب، صحة القاعدة، عمر آخر نسخة، حجم `storage` |
| `create NAME --domain D --image IMG --from DIR\|tar.gz [--admin-user U]` | مجلد جديد تحت `FTCTL_ROOT` (افتراضي `/opt/ftctl/instances`). يرفض إن لم تنجح `docker image inspect` للصورة، ثم `up -d --no-build` بلا بناء لـ family-web. أسرار عشوائية، كتلة Caddy، تسجيل. إعادة الأمر على نسخة صحية لا تُبدّل الأسرار |
| `upgrade NAME --image IMG` | قفل، نسخة إلزامية (فشلها يلغي الترقية)، قراءة الصورة السابقة من `APP_IMAGE` في `.env` وحفظها في `APP_IMAGE_PREVIOUS`، ثم `up -d --no-build`. الفشل يعيد الصورة. الهجرات لا تُرجَع مع الصورة؛ إن تغيّر المخطط فاستعد أرشيف ما قبل الترقية |
| `rollback NAME` | الرجوع إلى `APP_IMAGE_PREVIOUS` في `.env` عبر `--no-build`. الهجرات لا تُرجَع مع الصورة |
| `backup NAME` | نسخة داخل حاوية backup وطباعة اسم الأرشيف |
| `restore NAME ARCHIVE` | `scripts/restore.sh` من مجلد النسخة (يطلب كتابة الاسم) |
| `destroy NAME` | إيقاف، حذف كتلة Caddy، وسم `archived`، الإبقاء على المجلد والحجم. يرفض إن لم يطابق `INSTANCE_NAME` في `.env` |
| `destroy NAME --purge` | يرفض الأسماء المحجوزة والنسخ المتبنّاة (بلا `.ftctl-managed`) وأي مسار ليس تحت الجذر أو يحتوي السجل. ثم نسخة أخيرة (وإن كانت الحاوية متوقفة عبر `run --rm`)، نسخ الأرشيف و`.sha256` إلى `FTCTL_ARCHIVE_DIR` (افتراضي `/opt/ftctl/archive/<name>/`) والتحقق من البصمة، ثم حذف الحاويات والحجم والمجلد ووسم `purged` |
| `adopt NAME --dir DIR [--domain D] [--image IMG]` | تسجيل مجلد قائم بعد مطابقة `INSTANCE_NAME` ووجود الحجم `<name>_db_data`، بلا تعديل للبيانات |

`create` يرفض الأسماء `family` و`family2` و`familydemo` حتى لا تُستبدل نسخة قائمة بأسرار جديدة. لتسجيلها:

```bash
bash scripts/ftctl adopt family --dir /opt/family-tree --domain family.example.sslip.io
bash scripts/ftctl adopt family2 --dir /opt/family-tree-2 --domain family2.example.sslip.io
bash scripts/ftctl adopt familydemo --dir /opt/family-tree-demo --domain familydemo.example.sslip.io
```

غيّر المجلد والنطاق ليطابقا ما على الخادم. `adopt` لا يشغّل ولا يوقف الحاويات.

كلمة المدير الأولية تُكتب في `<dir>/.env` و`<dir>/.admin-initial-password` بصلاحية 600 ولا تُطبع في الطرفية. مجلدات `storage/uploads` و`storage/backups` تُملَّك لـ `1001:1001`.

وكيل Caddy: `FTCTL_EDGE_CADDYFILE` (افتراضي `/opt/edge/Caddyfile`) و`FTCTL_EDGE_CONTAINER` (افتراضي `family-edge-caddy`). تُنسخ نسخة من الملف قبل أي تعديل. المقترح يُتحقق منه عبر `caddy validate --config /dev/stdin` ثم يُكتب في الملف نفسه (`cat`، بلا `mv` حتى لا يتبدل inode الذي تركّبه الحاوية). كتلة الخيارات العامة `{ ... }` في أول الملف تبقى في مكانها وتُدرج المقاطع بعدها. إن غابت علامة `# END` يُلغى الحذف ولا يُمس باقي الملف. لا تُعاد تحميل الحاوية إلا إذا كان الملف المركّب داخلها هو نفس الملف، وإن فشل التحميل يُعاد النص السابق في المكان نفسه.

لا تشغّل `create` على خادم الإنتاج. لتجربة آمنة على خادم الاختبار `192.168.1.3` استخدم سجلًا ومجلدًا وملف Caddy منفصلين عن نسخة QA (المنفذ 8095) وعن `/opt/edge`، واسمًا جديدًا مثل `fttry`، ثم احذفها بـ `--purge`. التفاصيل في تقرير المهمة.

## الاستعادة

```bash
bash scripts/restore.sh storage/backups/family-tree-YYYY-MM-DD-HHMMSS.tar.gz
```

يعرض المشروع والحاوية المستهدفين ويطلب **كتابة اسم العائلة** (`INSTANCE_NAME`، أو `family`)
للتأكيد، ويتحقّق من checksums ومن تطابق العائلة في الأرشيف، ويأخذ نسخة أمان **إلزامية**
(الفشل يلغي الاستعادة)، ثم يوقف `family-web` و`family-backup` ويستعيد في معاملة واحدة
(`--single-transaction --exit-on-error`) ويعيد التشغيل، حتى عند الفشل.

### اختبار الاستعادة خارج الإنتاج

أنشئ نسخة اختبار (قاعدة بيانات منفصلة) واستعد فيها ثم احذفها — لا تختبر على
قاعدة الإنتاج. راجع سكربت `scripts/restore.sh` ووجّهه إلى مشروع compose اختباري.

## التحديث

```bash
bash scripts/update.sh
```

Workflow: نسخة احتياطية (فشلها يلغي التحديث) → وسم الصورة الحالية `:prev` → بناء (مع commit/تاريخ
البناء) → هجرة (تلقائيًا عند الإقلاع) → إعادة تشغيل → فحص `healthy` الدقيق.
عند الفشل: راجع السجلات؛ للعودة للصورة السابقة `docker tag <image>:prev <image>` ثم `up -d --no-build`،
ولعكس تغيّر المخطط استعد آخر نسخة عبر `restore.sh`.

## الاحتفاظ والخصوصية

- النسخ تُكتب بصلاحيات `0600`، وتُنشأ باسم مؤقت ثم تُنقل ذرّيًا (لا أرشيف مقطوع باسم صالح).
- الاحتفاظ متدرّج: كل النسخ لآخر 48 ساعة (`BACKUP_KEEP_ALL_HOURS`)، ثم أحدث نسخة لكل يوم حتى
  `BACKUP_RETENTION_DAYS`، مع حماية أحدث `BACKUP_KEEP_MIN` دائمًا؛ وتُحذف ملفات `.ftbackup` الأقدم.
- إن لم يُضبط `BACKUP_AGE_RECIPIENTS` تبقى النسخة `.tar.gz` غير مشفّرة بصلاحية 0600، مع تحذير واحد في كل تشغيل. إن ضُبط المتغير أو ملف المفاتيح ولم يُستخرج أي مفتاح `age1` يتوقف النسخ ولا يُكتب أرشيف واضح.
- قبل تفعيل التشفير حدّث سكربت السحب على جهاز الأرشفة (`scripts/pull-offsite-backups.sh`) حتى يقبل `.tar.gz.age`. الساحب القديم يتجاهل هذه الملفات فيبدو الأرشيف الخارجي متوقفًا.
- السحب الخارجي: اضبط `VPS_HOST` (و`KEY`/`DEST`) في `/etc/family-tree-offsite.env`؛ لا قيم افتراضية
  للعناوين في المستودع. فشل نسخة واحدة لا يوقف البقية ويُنهي الخدمة بحالة فشل (وحدة `OnFailure=` للتنبيه:
  `deploy/offsite/family-offsite-backup-failed.service.example`).

## تشفير النسخ بـ age

صورة `family-backup` الافتراضية هي `postgres:17-bookworm` (`BACKUP_IMAGE` غير مضبوط) حتى تبقى أوامر `--no-build` كما هي للنسخ الحالية، ومن دون وسم بناء داخل `compose.yaml`. عند ضبط `BACKUP_AGE_RECIPIENTS` أو `BACKUP_AGE_RECIPIENTS_FILE` يبني `install.sh` و`update.sh` صورة `family-tree-backup:17` من `Dockerfile.backup` (postgres + حزمة `age`) ويكتبان `BACKUP_IMAGE` في `.env`. لا يُعاد وسم صورة postgres الرسمية. بلا هذه الصورة يفشل النسخ إذا طُلب التشفير بدل كتابة أرشيف واضح.

فضّل `BACKUP_AGE_RECIPIENTS` داخل `.env` (مفاتيح عامة مفصولة بفاصلة). `BACKUP_AGE_RECIPIENTS_FILE` مسار **داخل** حاوية `family-backup` وليس على المضيف. الملف غير مركّب افتراضيًا؛ أضف حجمًا ثم أشر إليه، مثلاً:

```yaml
volumes:
  - ./secrets/age-recipients.txt:/run/age-recipients.txt:ro
```

و`BACKUP_AGE_RECIPIENTS_FILE=/run/age-recipients.txt`. المفاتيح العامة فقط:

```bash
age-keygen -o ~/age-family-key.txt
# السطر الذي يبدأ بـ age1 هو المفتاح العام. ضعه في BACKUP_AGE_RECIPIENTS.
```

الناتج `<name>.tar.gz.age` يُبث من `tar` إلى `age` ثم يُنقل ذرّيًا، وبصمة الملف المشفّر في `<name>.tar.gz.age.sha256`. لا يُترك أرشيف `.tar.gz` واضح. السحب الخارجي يتحقق من هذه البصمة **دون** فك التشفير.

المفتاح الخاص (`age-keygen`) يبقى خارج الـ VPS: نسخة غير متصلة، ونسخة في مدير كلمات المرور. لا يُنسخ إلى مجلد العائلة ولا إلى المستودع. الاستعادة تقرأ `BACKUP_AGE_IDENTITY` من بيئة المشغّل (جهاز المشغّل أو خادم السحب). إن لم يوجد `age` على المضيف تُستخدم صورة النسخ مؤقتًا. `restore.sh` يرفض المفتاح إن كان داخل مجلد النسخة.

تدوير المفاتيح: أضف المستلم الجديد إلى `BACKUP_AGE_RECIPIENTS` واترك الهوية القديمة لفك الأرشيفات القديمة. لا تحذف الهوية القديمة ما دام أرشيف شُفّر بها ما زال مطلوبًا.

تصدير `.ftbackup` من الواجهة خارج هذا المسار: ينزّله صاحب الحساب كما هو، ولا يمر على `age`.

تمرين استعادة (على نسخة تجريبية لا على العائلة ولا على QA):

1. خذ أرشيف `.tar.gz.age` وبصمة `.sha256` إلى جهاز فيه المفتاح الخاص.
2. تحقق: `sha256sum -c الملف.sha256`.
3. على نسخة `fttry` فقط: `BACKUP_AGE_IDENTITY=/path/outside/key.txt bash scripts/restore.sh <الأرشيف>`.
4. تأكد أن `manifest.json` يطابق اسم النسخة، ثم أوقف النسخة التجريبية واحذفها.
5. امسح المفتاح الخاص من الجهاز إن كان نُسخ مؤقتًا للتمرين.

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
| `./storage/backups` | النُسخ الاحتياطية (وملفات `.ftbackup` من الواجهة) |

حاوية الويب تركّب هذين المجلدين فقط (لا كل `storage`).

## استكشاف الأخطاء

- `family-web` غير صحّي: `docker compose logs family-web` (تحقّق من `DATABASE_URL`).
- قاعدة البيانات لا تُقلع: `docker compose logs family-db`.
- إعادة بناء نظيفة: `docker compose build --no-cache family-web && docker compose up -d`.
