-- طلب تسجيل فرد غير موجود في الشجرة. personId يصبح الأب المطابَق أو يبقى فارغًا.
-- الصفوف السابقة تبقى UPDATE وpersonId كما هو.

CREATE TYPE "EditRequestKind" AS ENUM ('UPDATE', 'NEW_MEMBER');

ALTER TABLE "EditRequest" ADD COLUMN "kind" "EditRequestKind" NOT NULL DEFAULT 'UPDATE';

ALTER TABLE "EditRequest" ALTER COLUMN "personId" DROP NOT NULL;
