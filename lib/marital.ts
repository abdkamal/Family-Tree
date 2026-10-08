import type { MaritalStatus } from "@prisma/client";
import type { Db } from "./people";
import type { PersonInput } from "./validation";

const MALE: Record<MaritalStatus, string> = {
  SINGLE: "أعزب",
  MARRIED: "متزوج",
  DIVORCED: "مطلق",
  WIDOWED: "أرمل",
};

const FEMALE: Record<MaritalStatus, string> = {
  SINGLE: "عزباء",
  MARRIED: "متزوجة",
  DIVORCED: "مطلقة",
  WIDOWED: "أرملة",
};

const GENERIC: Record<MaritalStatus, string> = {
  SINGLE: "أعزب/عزباء",
  MARRIED: "متزوج/متزوجة",
  DIVORCED: "مطلق/مطلقة",
  WIDOWED: "أرمل/أرملة",
};

/** تسمية الحالة. بلا جنس تُستخدم الصيغة العامة للفلاتر والجداول. */
export function maritalStatusLabel(
  status: MaritalStatus | null | undefined,
  gender?: "MALE" | "FEMALE" | null,
): string {
  if (!status) return "غير محدد";
  if (gender === "FEMALE") return FEMALE[status];
  if (gender === "MALE") return MALE[status];
  return GENERIC[status];
}

/**
 * يضبط الحالة إلى متزوج لمن لم تُثبَّت حالته يدويًا.
 * يُستدعى داخل معاملة الكتابة نفسها بعد إنشاء رابط زوج أو أب.
 */
export async function autoMarkMarried(db: Db, personIds: string[]) {
  const ids = [...new Set(personIds.filter(Boolean))];
  if (!ids.length) return;
  await db.person.updateMany({
    where: { id: { in: ids }, maritalStatusManual: false },
    data: { maritalStatus: "MARRIED" },
  });
}

/** إنشاء: قيمة مختارة تُثبَّت يدويًا، وغير المحدد يبقى قابلًا للقاعدة التلقائية. */
export function maritalFieldsForCreate(input: PersonInput) {
  if (input.maritalStatus == null) {
    return { maritalStatus: null as MaritalStatus | null, maritalStatusManual: false };
  }
  return { maritalStatus: input.maritalStatus, maritalStatusManual: true };
}

/** تعديل: لا تُقفل الحالة إلا إذا تغيّرت القيمة المرسلة عن المحفوظة. */
export function maritalFieldsForUpdate(
  input: PersonInput,
  existing: { maritalStatus: MaritalStatus | null; maritalStatusManual: boolean },
) {
  if (input.maritalStatus === undefined) {
    return {
      maritalStatus: existing.maritalStatus,
      maritalStatusManual: existing.maritalStatusManual,
    };
  }
  const changed = input.maritalStatus !== existing.maritalStatus;
  return {
    maritalStatus: input.maritalStatus,
    maritalStatusManual: changed ? true : existing.maritalStatusManual,
  };
}
