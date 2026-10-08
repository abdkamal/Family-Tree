// تطبيع النص العربي لأغراض البحث فقط. لا يُغيّر الاسم الأصلي المخزّن أو المعروض.

const TATWEEL = /ـ/g; // ـ
const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g; // تشكيل
const ALEF_VARIANTS = /[آأإٱ]/g; // آ أ إ ٱ -> ا
const YEH_VARIANTS = /[ى]/g; // ى -> ي
const TEH_MARBUTA = /ة/g; // ة -> ه
const HAMZA_STANDALONE = /[ءؤئ]/g; // ء ؤ ئ

// أرقام عربية-هندية وفارسية -> لاتينية
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

export function normalizeDigits(input: string): string {
  let out = "";
  for (const ch of input) {
    const ai = ARABIC_INDIC.indexOf(ch);
    if (ai >= 0) {
      out += String(ai);
      continue;
    }
    const ei = EASTERN_ARABIC_INDIC.indexOf(ch);
    if (ei >= 0) {
      out += String(ei);
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * تطبيع اسم عربي للبحث:
 * - توحيد يونيكود (NFKC)
 * - إزالة التطويل والتشكيل
 * - توحيد أشكال الألف والياء والتاء المربوطة والهمزات
 * - تحويل الأرقام إلى لاتينية
 * - دمج المسافات وقصّها والتحويل لحروف صغيرة (للاتيني المختلط)
 */
export function normalizeArabicName(input: string): string {
  if (!input) return "";
  let s = input.normalize("NFKC");
  s = normalizeDigits(s);
  s = s.replace(TATWEEL, "");
  s = s.replace(DIACRITICS, "");
  s = s.replace(ALEF_VARIANTS, "ا"); // ا
  s = s.replace(YEH_VARIANTS, "ي"); // ي
  s = s.replace(TEH_MARBUTA, "ه"); // ه
  s = s.replace(HAMZA_STANDALONE, "");
  s = s.replace(/\s+/g, " ").trim().toLowerCase();
  return s;
}

/** نسخة مطبّعة بلا مسافات أو فواصل لمطابقة الأسماء المركبة بصيغتيها. */
export function compactArabicSearch(input: string): string {
  return normalizeArabicName(input).replace(/[^\p{L}\p{N}]+/gu, "");
}

/** يستخرج الأرقام فقط من رقم الهاتف لبناء تمثيل بحث موحّد. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = normalizeDigits(input).replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}

/** تطبيع رقم الهوية: قصّ المسافات وتوحيد الأرقام، أو null إن كان فارغًا. */
export function normalizeNationalId(
  input: string | null | undefined,
): string | null {
  if (input == null) return null;
  const trimmed = normalizeDigits(String(input)).trim();
  return trimmed.length > 0 ? trimmed : null;
}
