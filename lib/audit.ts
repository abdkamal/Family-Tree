import { prisma } from "@/lib/db";
import type { Prisma } from "@prisma/client";

export type AuditChange = { field: string; from: string; to: string; sensitive?: boolean };

export type AuditEntry = {
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  entityLabel?: string | null;
  summary: string;
  metadata?: Record<string, unknown>;
};

type PersonAuditFields = {
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
  motherName: string | null;
  gender: "MALE" | "FEMALE";
  birthDate: Date | null;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: Date | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  kunya: string | null;
  educationLevel: string | null;
  universitySpecialization: string | null;
  skills: string | null;
  hobbies: string | null;
  notes: string | null;
  nationalId: string | null;
  phone: string | null;
  whatsapp: string | null;
};

const PERSON_FIELD_LABELS: Record<keyof PersonAuditFields, string> = {
  firstName: "الاسم",
  fatherName: "الأب",
  grandfatherName: "الجد",
  familyName: "العائلة",
  motherName: "اسم الأم",
  gender: "الجنس",
  birthDate: "تاريخ الميلاد",
  lifeStatus: "الحالة",
  deathDate: "تاريخ الوفاة",
  country: "الدولة",
  districtRegion: "المقاطعة",
  governorate: "المحافظة",
  city: "المدينة",
  neighborhood: "الحي",
  kunya: "الكنية",
  educationLevel: "آخر شهادة",
  universitySpecialization: "التخصص الجامعي",
  skills: "المهارات",
  hobbies: "الهوايات",
  notes: "الملاحظات",
  nationalId: "رقم الهوية",
  phone: "الهاتف",
  whatsapp: "رقم الواتساب",
};

const SENSITIVE_PERSON_FIELDS = new Set<keyof PersonAuditFields>([
  "nationalId",
  "phone",
  "whatsapp",
  "notes",
]);

function auditValue(field: keyof PersonAuditFields, value: PersonAuditFields[keyof PersonAuditFields]) {
  if (SENSITIVE_PERSON_FIELDS.has(field)) return value ? "تمت القيمة" : "فارغ";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (field === "gender") return value === "MALE" ? "ذكر" : "أنثى";
  if (field === "lifeStatus") return value === "DECEASED" ? "متوفى" : "حي";
  return value == null || value === "" ? "فارغ" : String(value);
}

/** يقارن الحقول المعروضة فقط؛ لا يسجل نص الحقول الحساسة. */
export function personAuditChanges(before: PersonAuditFields, after: PersonAuditFields): AuditChange[] {
  return (Object.keys(PERSON_FIELD_LABELS) as (keyof PersonAuditFields)[]).flatMap((field) => {
    const from = auditValue(field, before[field]);
    const to = auditValue(field, after[field]);
    return from === to ? [] : [{ field: PERSON_FIELD_LABELS[field], from, to, sensitive: SENSITIVE_PERSON_FIELDS.has(field) }];
  });
}

/** يسجّل وصفًا آمنًا للعملية؛ لا تمرّر كلمات مرور أو محتوى بيانات حساسة. */
export async function recordAudit(entry: AuditEntry) {
  try {
    const { metadata, ...data } = entry;
    await prisma.auditLog.create({
      data: { ...data, ...(metadata ? { metadata: metadata as Prisma.InputJsonValue } : {}) },
    });
  } catch (error) {
    // لا نُفشل العملية الأصلية إن تعذّر التوثيق، مع إبقاء أثر تقني للخادم.
    console.error("[audit] failed to record action", (error as Error).message);
  }
}
