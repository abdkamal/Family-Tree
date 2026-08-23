ALTER TABLE "Person"
  ADD COLUMN "whatsapp" TEXT,
  ADD COLUMN "whatsappSearch" TEXT;

CREATE INDEX "Person_whatsappSearch_idx" ON "Person"("whatsappSearch");
