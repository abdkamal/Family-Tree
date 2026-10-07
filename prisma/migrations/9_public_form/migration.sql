-- نموذج تحديث بيانات العائلة: مفتاح في الإعدادات، جلسات تحقق، وطابور مراجعة.
-- إضافي ومتوافق مع البيانات السابقة (أعمدة بقيم افتراضية وجداول جديدة فقط).

CREATE TYPE "EditRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'PARTIAL');

ALTER TABLE "AppSettings" ADD COLUMN "publicFormEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AppSettings" ADD COLUMN "publicFormMessage" TEXT;

CREATE TABLE "PublicFormSession" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "personId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipHash" TEXT,
    "pendingPhotoId" TEXT,
    CONSTRAINT "PublicFormSession_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EditRequest" (
    "id" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "status" "EditRequestStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "photoUploadId" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewerUserId" UUID,
    "reviewNote" TEXT,
    "ipHash" TEXT,
    CONSTRAINT "EditRequest_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PublicFormSession_tokenHash_key" ON "PublicFormSession"("tokenHash");
CREATE INDEX "PublicFormSession_personId_idx" ON "PublicFormSession"("personId");
CREATE INDEX "PublicFormSession_expiresAt_idx" ON "PublicFormSession"("expiresAt");
CREATE INDEX "EditRequest_personId_idx" ON "EditRequest"("personId");
CREATE INDEX "EditRequest_status_idx" ON "EditRequest"("status");
CREATE INDEX "EditRequest_submittedAt_idx" ON "EditRequest"("submittedAt");

ALTER TABLE "PublicFormSession"
  ADD CONSTRAINT "PublicFormSession_personId_fkey"
  FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EditRequest"
  ADD CONSTRAINT "EditRequest_personId_fkey"
  FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EditRequest"
  ADD CONSTRAINT "EditRequest_reviewerUserId_fkey"
  FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
