-- الحالة الاجتماعية. الصفوف السابقة تبقى غير محددة حتى التعبئة أدناه.
-- التعبئة مرة واحدة ومن ثم لا تُعاد كتابة صف ثُبّت يدويًا.

CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED');

ALTER TABLE "Person" ADD COLUMN "maritalStatus" "MaritalStatus";
ALTER TABLE "Person" ADD COLUMN "maritalStatusManual" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "Person_maritalStatus_idx" ON "Person"("maritalStatus");

UPDATE "Person" AS p
SET "maritalStatus" = 'MARRIED'
WHERE p."maritalStatusManual" = false
  AND p."maritalStatus" IS NULL
  AND (
    EXISTS (
      SELECT 1 FROM "SpouseRelation" AS s
      WHERE s."personAId" = p.id OR s."personBId" = p.id
    )
    OR EXISTS (
      SELECT 1 FROM "ParentChild" AS c
      WHERE c."parentId" = p.id
    )
  );
