// المصطلحات العربية البشرية المشتقّة من الجنس.

export type Gender = "MALE" | "FEMALE";

export const genderLabel = (g: Gender) => (g === "MALE" ? "ذكر" : "أنثى");

/** دور الوالد المُشتق من جنس الوالد. */
export const parentLabel = (g: Gender) => (g === "MALE" ? "الأب" : "الأم");

/** ابن/ابنة حسب جنس الطفل. */
export const childLabel = (g: Gender) => (g === "MALE" ? "ابن" : "ابنة");

/** أخ/أخت حسب الجنس. */
export const siblingLabel = (g: Gender) => (g === "MALE" ? "أخ" : "أخت");

/** زوج/زوجة حسب جنس الطرف الآخر. */
export const spouseLabel = (g: Gender) => (g === "MALE" ? "زوج" : "زوجة");

/** دور الوالد (FATHER/MOTHER) المُشتق من الجنس. */
export const parentRoleFromGender = (g: Gender): "FATHER" | "MOTHER" =>
  g === "MALE" ? "FATHER" : "MOTHER";
