// حساب العمر وعرضه بالعربية. التواريخ تُعامل كـ Date-only (بدون توقيت)
// لتجنّب انزياح المنطقة الزمنية.

export type LifeStatus = "ALIVE" | "DECEASED";

/** يحوّل قيمة تاريخ (Date | string ISO) إلى أجزاء سنة/شهر/يوم بتقويم UTC. */
function toYMD(value: Date | string): { y: number; m: number; d: number } {
  const date = typeof value === "string" ? new Date(value) : value;
  return {
    y: date.getUTCFullYear(),
    m: date.getUTCMonth(),
    d: date.getUTCDate(),
  };
}

/**
 * يحسب عدد السنوات الكاملة بين تاريخين.
 * يتعامل مع 29 فبراير: من وُلد في 29/2 يُحسب عيد ميلاده في 28/2 في السنوات
 * غير الكبيسة (يبلغ عامًا جديدًا في آخر يوم فبراير).
 */
export function yearsBetween(from: Date | string, to: Date | string): number {
  const a = toYMD(from);
  const b = toYMD(to);
  let years = b.y - a.y;
  // هل مرّ عيد الميلاد هذا العام؟
  const hadBirthday = b.m > a.m || (b.m === a.m && b.d >= a.d);
  if (!hadBirthday) years -= 1;
  return years;
}

export interface AgeInput {
  birthDate: Date | string | null;
  lifeStatus: LifeStatus;
  deathDate: Date | string | null;
  now?: Date;
}

export interface AgeResult {
  /** عدد السنوات إن أمكن حسابه، وإلا null */
  years: number | null;
  /** النص الجاهز للعرض بالعربية */
  label: string;
}

/**
 * يحسب العمر المعروض:
 * - حيّ + ميلاد معروف: "46 سنة"
 * - حيّ + ميلاد مجهول: "غير معروف"
 * - متوفى + ميلاد ووفاة معروفان: "توفي عن عمر 75 سنة"
 * - متوفى + ناقص المعلومات: "متوفى"
 */
export function computeAge(input: AgeInput): AgeResult {
  const now = input.now ?? new Date();

  if (input.lifeStatus === "DECEASED") {
    if (input.birthDate && input.deathDate) {
      const years = yearsBetween(input.birthDate, input.deathDate);
      return { years, label: `توفي عن عمر ${years} سنة` };
    }
    return { years: null, label: "متوفى" };
  }

  // حيّ
  if (!input.birthDate) {
    return { years: null, label: "غير معروف" };
  }
  const years = yearsBetween(input.birthDate, now);
  return { years, label: `${years} سنة` };
}

/** صيغة عرض التاريخ بالعربية dd/mm/yyyy من قيمة Date-only. */
export function formatDateAr(value: Date | string | null): string | null {
  if (!value) return null;
  const { y, m, d } = toYMD(value);
  const dd = String(d).padStart(2, "0");
  const mm = String(m + 1).padStart(2, "0");
  return `${dd}/${mm}/${y}`;
}

/** صيغة ISO للتاريخ YYYY-MM-DD من قيمة Date-only (لحقول الإدخال). */
export function toISODate(value: Date | string | null): string | null {
  if (!value) return null;
  const { y, m, d } = toYMD(value);
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
