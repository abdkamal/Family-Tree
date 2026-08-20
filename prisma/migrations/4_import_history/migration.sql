-- v1.2.0: سجل إداري غير هدّام لعمليات استيراد البيانات.
CREATE TABLE "ImportBatch" (
  "id" UUID NOT NULL,
  "filename" TEXT NOT NULL,
  "adminUserId" UUID NOT NULL,
  "rowCount" INTEGER NOT NULL,
  "newPeople" INTEGER NOT NULL DEFAULT 0,
  "updatedPeople" INTEGER NOT NULL DEFAULT 0,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "conflicts" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'COMPLETED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ImportBatch_createdAt_idx" ON "ImportBatch"("createdAt");
CREATE INDEX "ImportBatch_adminUserId_idx" ON "ImportBatch"("adminUserId");
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_adminUserId_fkey"
  FOREIGN KEY ("adminUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
