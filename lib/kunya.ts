// حساب الكنية التلقائية من الابن الذكر الأكبر — منطق نقي قابل للاختبار.

export interface KunyaSon {
  firstName: string | null;
  birthDate: Date | string | null;
  /** ترتيب مسجّل يُستخدم عند غياب تاريخ الميلاد (الأقدم إنشاءً أولًا). */
  order: number;
}

function toTime(d: Date | string | null): number | null {
  if (!d) return null;
  const t = typeof d === "string" ? Date.parse(d) : d.getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * يختار الابن الأكبر:
 * 1) الأقدم ميلادًا أولًا.
 * 2) من لا ميلاد له بعد أصحاب الميلاد، مرتّبين حسب الترتيب المسجّل.
 * لا يستخدم UUID أو ترتيبًا عشوائيًا.
 */
export function pickEldestSon(sons: KunyaSon[]): KunyaSon | null {
  const withName = sons.filter((s) => s.firstName && s.firstName.trim());
  if (withName.length === 0) return null;
  const sorted = [...withName].sort((a, b) => {
    const ta = toTime(a.birthDate);
    const tb = toTime(b.birthDate);
    if (ta != null && tb != null) return ta - tb; // الأقدم ميلادًا
    if (ta != null) return -1; // من له ميلاد يسبق من لا ميلاد له
    if (tb != null) return 1;
    return a.order - b.order; // كلاهما بلا ميلاد → الترتيب المسجّل
  });
  return sorted[0] ?? null;
}

/**
 * يحسب الكنية التلقائية. لا تُستنتج من الابنة — إن لم يوجد ابن ذكر تكون فارغة.
 * gender = جنس الشخص صاحب الكنية (أب/أم).
 */
export function computeAutoKunya(
  gender: "MALE" | "FEMALE",
  sons: KunyaSon[],
): string | null {
  const eldest = pickEldestSon(sons);
  if (!eldest || !eldest.firstName) return null;
  const prefix = gender === "MALE" ? "أبو" : "أم";
  return `${prefix} ${eldest.firstName.trim()}`;
}
