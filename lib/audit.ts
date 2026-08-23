import { prisma } from "@/lib/db";

export type AuditEntry = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  entityLabel?: string | null;
  summary: string;
  metadata?: Record<string, string | number | boolean | null> | null;
};

/** يسجّل وصفًا آمنًا للعملية؛ لا تمرّر كلمات مرور أو محتوى بيانات حساسة. */
export async function recordAudit(entry: AuditEntry) {
  try {
    const { metadata, ...data } = entry;
    await prisma.auditLog.create({
      data: { ...data, ...(metadata ? { metadata } : {}) },
    });
  } catch (error) {
    // لا نُفشل العملية الأصلية إن تعذّر التوثيق، مع إبقاء أثر تقني للخادم.
    console.error("[audit] failed to record action", (error as Error).message);
  }
}
