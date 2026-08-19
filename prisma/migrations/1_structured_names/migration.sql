-- تقسيم الاسم إلى أجزاء منظّمة مع الحفاظ على الأسماء القديمة (بلا فقد بيانات).

-- 1) إضافة أعمدة الاسم الجديدة (كلها اختيارية)
ALTER TABLE "Person" ADD COLUMN "firstName" TEXT;
ALTER TABLE "Person" ADD COLUMN "fatherName" TEXT;
ALTER TABLE "Person" ADD COLUMN "grandfatherName" TEXT;
ALTER TABLE "Person" ADD COLUMN "familyName" TEXT;
ALTER TABLE "Person" ADD COLUMN "legacyFullName" TEXT;

-- 2) نقل الاسم الحالي إلى legacyFullName للسجلات الموجودة (بلا تقسيم أعمى)
UPDATE "Person" SET "legacyFullName" = "fullName" WHERE "legacyFullName" IS NULL;

-- 3) فهارس للبحث على أجزاء الاسم
CREATE INDEX "Person_firstName_idx" ON "Person"("firstName");
CREATE INDEX "Person_familyName_idx" ON "Person"("familyName");
