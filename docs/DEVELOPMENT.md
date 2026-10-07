# التطوير المباشر على الخادم

الخادم `192.168.1.3` يشغّل التطبيق اليومي في وضع Next.js development على
`http://192.168.1.3:8090`. المصدر في `/opt/family-tree` مربوط مباشرة بالحاوية؛
لذلك تعديل ملف وحفظه يؤدي إلى Fast Refresh من دون Docker build أو release.

> **تحذير:** `family-dev` يشغّل `next dev` (بلا تحسينات/حماية الإنتاج) على **قاعدة البيانات
> الحقيقية**. لذلك يُربط افتراضيًا على `127.0.0.1` فقط. للوصول من الشبكة المحلية اضبط
> `DEV_BIND_IP=192.168.1.3` (عنوان الخادم) في `.env` عن قصد، وافهم أن أي جهاز على الشبكة
> سيصل لواجهة تطوير على بيانات حقيقية.

> اختبارات Playwright لهاتف iPhone SE (WebKit) اختيارية: `npx playwright install webkit` ثم
> `E2E_WEBKIT=1 npx playwright test --project=mobile-iphone-se` (صورة Dockerfile.playwright لا تثبّت WebKit).

## الأوامر

```bash
cd /opt/family-tree
./scripts/dev-start.sh
./scripts/dev-stop.sh
./scripts/dev-restart.sh
./scripts/dev-logs.sh
```

`family-dev` يستعمل named volumes مستقلة لـ`node_modules` و`.next`، بينما
`storage` وPostgreSQL الحاليان لا يُعاد إنشاؤهما. لا تشغّل `docker compose up`
للإنتاج أثناء وضع التطوير، لأن المنفذ 8090 محجوز لحاوية التطوير.

## Prisma وقاعدة البيانات

التشغيل العادي لا يطبق migrations. عند تعديل `prisma/schema.prisma` شغّل أولًا
`npx prisma generate` داخل `family-dev`، وطبّق فقط migration رسمية وآمنة بعد
مراجعتها. لا تستخدم `prisma db push` أو `migrate reset` على هذه القاعدة.
أسماء مجلدات `prisma/migrations` تُطبَّق بالترتيب المعجمي، فيجب أن يبقى اسم المجلد الجديد بعد اسم المجلد السابق.

## CI

الملف `.github/workflows/ci.yml` يعمل على GitHub Actions لكل فرع ولكل طلب دمج. اختبارات المتصفح تبدأ من قاعدة فارغة بعد ترحيل المخطط وحساب مدير اصطناعي؛ المواصفات تنشئ أشخاصها بأسماء داخل الاختبار ولا تعتمد على بيانات عائلة حقيقية. WebKit لا يُثبَّت في CI. إن ظهرت ملفات تكامل متخطاة تفشل المهمة (`scripts/ci/assert-no-skipped-files.mjs`).

## متى نعيد البناء؟

لا يلزم بناء Image لتعديلات TypeScript/CSS/UI/API المعتادة. أعد التشغيل فقط عند
تغيير environment أو dependency أو Docker configuration. بناء الإنتاج والاختبار
الكامل وtag الإصدار محجوزة لطلب Release صريح.

## العودة إلى الإنتاج

أوقف `family-dev` ثم استخدم `compose.yaml` وصورة إصدار تم التحقق منها. لا تحذف
volumes الخاصة بالتطوير إلا إذا أردت إعادة تثبيت الاعتماديات عمدًا.
