/**
 * ترتيب الإخوة في الشجرة: الأكبر ميلادًا أولًا. من لا يملك تاريخ ميلاد
 * يظل بعد أصحاب التواريخ، ثم نستخدم الاسم ككسر تعادل ثابت فقط.
 */
export function compareSiblingsByAge(
  a: { birthDate: string | null; fullName: string },
  b: { birthDate: string | null; fullName: string },
): number {
  if (a.birthDate && b.birthDate) {
    const byBirth = a.birthDate.localeCompare(b.birthDate);
    if (byBirth !== 0) return byBirth;
  } else if (a.birthDate) {
    return -1;
  } else if (b.birthDate) {
    return 1;
  }
  return a.fullName.localeCompare(b.fullName, "ar");
}
