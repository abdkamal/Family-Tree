-- سقف رفع الصور لكل جلسة نموذج. القيمة الافتراضية تُبقي الجلسات القائمة صالحة.
ALTER TABLE "PublicFormSession" ADD COLUMN "photoUploads" INTEGER NOT NULL DEFAULT 0;
