import type { SpouseMotherAssignment } from "./relations";

/** وصف واضح لنتيجة حفظ الزواج وما أضيف فعليًا، لا مجرد نجاح الطلب. */
export function spouseMotherMessage(result: SpouseMotherAssignment): string {
  if (result.reason === "multiple-spouses") {
    return "تم حفظ الزواج. يوجد أكثر من زوجة؛ اختر الأم لكل ابن يدويًا، ولم تتغير علاقات الأبناء.";
  }
  if (result.reason === "not-applicable") {
    return "تم حفظ الزواج دون إضافة روابط أم تلقائية.";
  }
  const parts = [result.linkedChildren.length
    ? `تم حفظ الزواج وربط الزوجة كأم لـ ${result.linkedChildren.length} من الأبناء.`
    : "تم حفظ الزواج. لا يوجد أبناء مؤهلون لربط أم تلقائيًا."];
  if (result.preservedMothers) parts.push(`حُفظت الأم المسجلة لدى ${result.preservedMothers} من الأبناء دون تغيير.`);
  if (result.skippedDates) parts.push(`لم يُربط ${result.skippedDates} بسبب تعارض تواريخ الميلاد أو الوفاة؛ يلزم التحقق يدويًا.`);
  return parts.join(" ");
}
