-- دعم عدة فروع مستقلة: عمود يميّز جذور الفروع (بلا أب شجري) عن الأزواج/غير المرتبطين.

ALTER TABLE "Person" ADD COLUMN "isBranchRoot" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Person_isBranchRoot_idx" ON "Person"("isBranchRoot");

-- تعليم الجذور المعروضة حاليًا كجذور فروع:
-- (أ) كل شخص بلا أب شجري ولديه أبناء شجريون (يظهر كجذر فرع فعلًا)
UPDATE "Person" p
SET "isBranchRoot" = true
WHERE p."treeParentId" IS NULL
  AND p."isArchived" = false
  AND EXISTS (SELECT 1 FROM "Person" c WHERE c."treeParentId" = p."id");

-- (ب) الجذر الأساسي المضبوط في الإعدادات
UPDATE "Person" p
SET "isBranchRoot" = true
WHERE p."id" = (SELECT "rootPersonId" FROM "AppSettings" WHERE "id" = 1);
