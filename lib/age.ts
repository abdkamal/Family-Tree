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

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/**
 * تاريخ "اليوم" في منطقة زمنية معيّنة كـ Date-only (منتصف ليل UTC لذلك اليوم المحلي).
 * يمنع انزياح اليوم قرب منتصف الليل عند الاعتماد على UTC فقط.
 */
export function todayInTimezone(timeZone: string, now: Date = new Date()): Date {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const y = get("year"), m = get("month"), d = get("day");
    if (y && m && d) return new Date(Date.UTC(y, m - 1, d));
  } catch {
    // منطقة غير صالحة: نرجع إلى UTC
  }
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/**
 * يحسب عدد السنوات الكاملة بين تاريخين.
 * يتعامل مع 29 فبراير: من وُلد في 29/2 يُحسب عيد ميلاده في 28/2 في السنوات
 * غير الكبيسة (يبلغ عامًا جديدًا في آخر يوم فبراير) — نفس قاعدة أعياد الميلاد.
 */
export function yearsBetween(from: Date | string, to: Date | string): number {
  const a = toYMD(from);
  const b = toYMD(to);
  let years = b.y - a.y;
  const birthdayDay = a.m === 1 && a.d === 29 && !isLeapYear(b.y) ? 28 : a.d;
  // هل مرّ عيد الميلاد هذا العام؟
  const hadBirthday = b.m > a.m || (b.m === a.m && b.d >= birthdayDay);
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
