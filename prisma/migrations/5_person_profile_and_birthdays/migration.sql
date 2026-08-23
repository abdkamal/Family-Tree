-- Extend each person's profile with optional education and interest fields.
CREATE TYPE "EducationLevel" AS ENUM (
  'PREPARATORY',
  'SECONDARY',
  'DIPLOMA',
  'BACHELOR',
  'MASTER',
  'DOCTORATE'
);

ALTER TABLE "Person"
  ADD COLUMN "fullNameCompactSearch" TEXT,
  ADD COLUMN "educationLevel" "EducationLevel",
  ADD COLUMN "universitySpecialization" TEXT,
  ADD COLUMN "skills" TEXT,
  ADD COLUMN "hobbies" TEXT;

UPDATE "Person"
SET "fullNameCompactSearch" = regexp_replace("fullNameSearch", '[^[:alnum:]ء-ي]+', '', 'g');

ALTER TABLE "Person" ALTER COLUMN "fullNameCompactSearch" SET NOT NULL;

CREATE INDEX "Person_educationLevel_idx" ON "Person"("educationLevel");
CREATE INDEX "Person_fullNameCompactSearch_idx" ON "Person"("fullNameCompactSearch");
