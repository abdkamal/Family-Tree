// منطق الأسماء المركزي: بناء الاسم المعروض من الأجزاء، واشتقاق قيم الطفل
// الافتراضية من الأب. دوال خالصة قابلة للاختبار — لا تُكرّر هذا المنطق في الواجهة.

export interface NameParts {
  firstName?: string | null;
  fatherName?: string | null;
  grandfatherName?: string | null;
  familyName?: string | null;
  legacyFullName?: string | null;
}

/** اسم الأم المعروض: النص المخزّن إن وُجد، وإلا اسم الأم المرتبطة. */
export function shownMotherName(
  stored: string | null | undefined,
  linkedFullName: string | null | undefined,
): string | null {
  const text = stored?.trim();
  if (text) return text;
  const linked = linkedFullName?.trim();
  return linked || null;
}

/** يقصّ القيمة ويدمج المسافات المتعددة إلى واحدة، أو null إن أصبحت فارغة. */
export function normalizeNamePart(
  value: string | null | undefined,
): string | null {
  if (value == null) return null;
  const cleaned = value.replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * يبني الاسم المعروض من الأجزاء بترتيب: الاسم، الأب، الجد، العائلة.
 * يتجاهل القيم الفارغة/الغائبة، وبلا مسافات مزدوجة.
 * إن لم توجد أي أجزاء، يعود إلى legacyFullName (للبيانات القديمة).
 */
export function buildPersonDisplayName(p: NameParts): string {
  const parts = [p.firstName, p.fatherName, p.grandfatherName, p.familyName]
    .map((x) => normalizeNamePart(x))
    .filter((x): x is string => !!x);
  if (parts.length > 0) return parts.join(" ");
  return normalizeNamePart(p.legacyFullName) ?? "";
}

/** هل يملك الشخص أجزاء اسم منظّمة (مقابل اسم قديم فقط)؟ */
export function hasStructuredName(p: NameParts): boolean {
  return !!(
    normalizeNamePart(p.firstName) ||
    normalizeNamePart(p.fatherName) ||
    normalizeNamePart(p.grandfatherName) ||
    normalizeNamePart(p.familyName)
  );
}

export interface ChildNameDefaults {
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
}

/**
 * يشتقّ قيم اسم الطفل الافتراضية من بيانات الأب:
 *   child.fatherName      = parent.firstName
 *   child.grandfatherName = parent.fatherName
 *   child.familyName      = parent.familyName
 * لا يخترع بيانات غير معروفة (يُبقيها null).
 */
export function deriveChildNameDefaults(parent: NameParts): ChildNameDefaults {
  return {
    fatherName: normalizeNamePart(parent.firstName),
    grandfatherName: normalizeNamePart(parent.fatherName),
    familyName: normalizeNamePart(parent.familyName),
  };
}
