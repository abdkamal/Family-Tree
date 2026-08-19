-- الإصدار 1.1.0: كنية + مكان إقامة منظّم + مواضع يدوية + إعدادات (اسم العائلة/الدولة/الألوان)
-- هجرة غير هدّامة: إضافة أعمدة اختيارية فقط، بلا مساس بالبيانات أو UUIDs الحالية.

-- enum جديد للكنية
DO $$ BEGIN
  CREATE TYPE "KunyaMode" AS ENUM ('AUTO', 'MANUAL');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- أعمدة Person الجديدة
ALTER TABLE "Person"
  ADD COLUMN IF NOT EXISTS "country" TEXT,
  ADD COLUMN IF NOT EXISTS "districtRegion" TEXT,
  ADD COLUMN IF NOT EXISTS "governorate" TEXT,
  ADD COLUMN IF NOT EXISTS "city" TEXT,
  ADD COLUMN IF NOT EXISTS "neighborhood" TEXT,
  ADD COLUMN IF NOT EXISTS "kunya" TEXT,
  ADD COLUMN IF NOT EXISTS "kunyaMode" "KunyaMode" NOT NULL DEFAULT 'AUTO',
  ADD COLUMN IF NOT EXISTS "kunyaSearch" TEXT,
  ADD COLUMN IF NOT EXISTS "posX" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "posY" DOUBLE PRECISION;

-- أعمدة AppSettings الجديدة
ALTER TABLE "AppSettings"
  ADD COLUMN IF NOT EXISTS "familyName" TEXT,
  ADD COLUMN IF NOT EXISTS "baseCountry" TEXT NOT NULL DEFAULT 'فلسطين',
  ADD COLUMN IF NOT EXISTS "cardColors" JSONB;

-- فهارس للفلاتر/البحث الجديدة
CREATE INDEX IF NOT EXISTS "Person_country_idx" ON "Person"("country");
CREATE INDEX IF NOT EXISTS "Person_governorate_idx" ON "Person"("governorate");
CREATE INDEX IF NOT EXISTS "Person_city_idx" ON "Person"("city");
CREATE INDEX IF NOT EXISTS "Person_kunyaSearch_idx" ON "Person"("kunyaSearch");
