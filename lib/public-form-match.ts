// مطابقة التحقق من النموذج العام، وإخفاء الحقول، وفرق القيم المقترحة.
// دوال نقية بلا قاعدة بيانات حتى تُختبر وحديًا.
import { z } from "zod";
import { normalizeArabicName, normalizeNationalId } from "./arabic";
import { birthDateProblem, deathDateProblem, requiredNationalIdField, requiredPhoneField } from "./contact";
import { educationLevelSchema, genderSchema, lifeStatusSchema, maritalStatusSchema } from "./validation";

export const VERIFY_ERROR = "تعذّر التحقق من البيانات. تأكد منها أو تواصل مع مسؤول العائلة.";

/** حقول السجل الشخصي التي يجوز للفرد اقتراحها. الهوية والجنس والملاحظات والكنية مستثناة. */
export const SELF_FIELDS = [
  "firstName",
  "fatherName",
  "grandfatherName",
  "familyName",
  "motherName",
  "birthDate",
  "lifeStatus",
  "maritalStatus",
  "deathDate",
  "phone",
  "whatsapp",
  "country",
  "districtRegion",
  "governorate",
  "city",
  "neighborhood",
  "educationLevel",
  "universitySpecialization",
  "skills",
  "hobbies",
] as const;

/** حقول القريب: كالسجل الشخصي مع الإقامة، والهوية فقط إن كانت فارغة. */
export const RELATIVE_FIELDS = [...SELF_FIELDS, "residence", "nationalId"] as const;

export type SelfField = (typeof SELF_FIELDS)[number];
export type RelativeField = (typeof RELATIVE_FIELDS)[number];

export const FIELD_LABELS: Record<string, string> = {
  firstName: "الاسم",
  fatherName: "اسم الأب",
  grandfatherName: "اسم الجد",
  familyName: "اسم العائلة",
  motherName: "اسم الأم",
  birthDate: "تاريخ الميلاد",
  lifeStatus: "الحالة",
  maritalStatus: "الحالة الاجتماعية",
  deathDate: "تاريخ الوفاة",
  phone: "الهاتف",
  whatsapp: "واتساب",
  country: "الدولة",
  districtRegion: "المنطقة",
  governorate: "المحافظة",
  city: "المدينة",
  neighborhood: "الحي",
  residence: "الإقامة",
  educationLevel: "آخر شهادة",
  universitySpecialization: "التخصص",
  skills: "المهارات",
  hobbies: "الهوايات",
  nationalId: "رقم الهوية",
  gender: "الجنس",
};

export function firstArabicWord(input: string | null | undefined): string {
  const normalized = normalizeArabicName(input ?? "");
  return normalized.split(" ").filter(Boolean)[0] ?? "";
}

/**
 * يطابق اسم الأم المدخل مع الكلمة الأولى من حقل اسم الأم أو مع الاسم الأول للأم المرتبطة.
 * التطبيع العربي يوحّد الهمزات والتاء المربوطة قبل المقارنة.
 */
export function motherNameMatches(
  given: string | null | undefined,
  motherName: string | null | undefined,
  linkedMotherFirstName: string | null | undefined,
): boolean {
  const needle = firstArabicWord(given);
  if (!needle) return false;
  const options = [motherName, linkedMotherFirstName]
    .map((value) => firstArabicWord(value))
    .filter(Boolean);
  return options.some((option) => option === needle);
}

export function nationalIdsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = normalizeNationalId(a);
  const right = normalizeNationalId(b);
  return !!left && left === right;
}

/** يخفي القيمة ويبقي آخر أربعة محارف: •••• 4821 */
export function maskSensitive(value: string | null | undefined): string | null {
  if (!value) return null;
  const compact = value.replace(/\s+/g, "");
  if (!compact) return null;
  return `•••• ${compact.slice(-4)}`;
}

export function canonValue(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

/** يُبقي الحقول المسموحة التي تغيّرت فعلًا، مع لقطة للقيمة السابقة. */
export function diffFields(
  current: Record<string, unknown>,
  proposed: Record<string, unknown>,
  allowed: readonly string[],
): { changes: Record<string, string | null>; before: Record<string, string | null> } {
  const changes: Record<string, string | null> = {};
  const before: Record<string, string | null> = {};
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(proposed, key)) continue;
    const next = canonValue(proposed[key]);
    const prev = canonValue(current[key]);
    if (next === prev) continue;
    changes[key] = next === "" ? null : next;
    before[key] = prev === "" ? null : prev;
  }
  return { changes, before };
}

export function valuesStale(
  before: Record<string, unknown> | null | undefined,
  current: Record<string, unknown>,
): boolean {
  if (!before) return false;
  return Object.keys(before).some((key) => canonValue(before[key]) !== canonValue(current[key]));
}

export interface NewPersonInput {
  gender?: string | null;
  birthDate?: string | null;
  lifeStatus?: string | null;
  deathDate?: string | null;
  phone?: string | null;
  nationalId?: string | null;
}

/** تفاصيل شخص جديد (ابن أو زوج) كأسطر جاهزة للعرض في المراجعة؛ الحقول الفارغة لا تظهر. */
export function newPersonLines(p: NewPersonInput, motherName?: string | null): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  if (p.gender) lines.push({ label: "الجنس", value: p.gender === "FEMALE" ? "أنثى" : "ذكر" });
  if (p.birthDate) lines.push({ label: "تاريخ الميلاد", value: p.birthDate });
  lines.push({ label: "الحالة", value: p.lifeStatus === "DECEASED" ? "متوفى" : "حي" });
  if (p.lifeStatus === "DECEASED" && p.deathDate) lines.push({ label: "تاريخ الوفاة", value: p.deathDate });
  if (motherName) lines.push({ label: "الأم", value: motherName });
  if (p.phone) lines.push({ label: "الهاتف", value: p.phone });
  if (p.nationalId) lines.push({ label: "رقم الهوية", value: p.nationalId });
  return lines;
}

const memberDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "صيغة التاريخ يجب أن تكون YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "تاريخ غير صالح");

const optionalMemberText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null));

/** الاسم المكتوب للأب/الجد لا يطابق سجل الأب بعد التطبيع العربي. */
export function typedFatherMismatch(
  fatherName: string | null | undefined,
  grandfatherName: string | null | undefined,
  record: { firstName: string | null; fatherName: string | null } | null,
): boolean {
  if (!record) return false;
  return normalizeArabicName(fatherName ?? "") !== normalizeArabicName(record.firstName ?? "")
    || normalizeArabicName(grandfatherName ?? "") !== normalizeArabicName(record.fatherName ?? "");
}

/** تسجيل فرد غير موجود في الشجرة. الحقول الأساسية كلها مطلوبة. */
export const newMemberSchema = z
  .object({
    firstName: z.string().trim().min(1, "الاسم الأول مطلوب").max(150),
    fatherName: z.string().trim().min(1, "اسم الأب مطلوب").max(150),
    grandfatherName: z.string().trim().min(1, "اسم الجد مطلوب").max(150),
    familyName: optionalMemberText(150),
    gender: genderSchema,
    birthDate: memberDate,
    nationalId: requiredNationalIdField,
    motherName: z.string().trim().min(1, "اسم الأم مطلوب").max(150),
    fatherNationalId: requiredNationalIdField,
    phone: requiredPhoneField,
    lifeStatus: lifeStatusSchema,
    deathDate: memberDate.optional().nullable(),
    maritalStatus: maritalStatusSchema.optional().nullable(),
    whatsapp: optionalMemberText(40),
    country: optionalMemberText(120),
    districtRegion: optionalMemberText(120),
    governorate: optionalMemberText(120),
    city: optionalMemberText(120),
    neighborhood: optionalMemberText(120),
    educationLevel: educationLevelSchema.optional().nullable(),
    universitySpecialization: optionalMemberText(200),
    skills: optionalMemberText(2000),
    hobbies: optionalMemberText(2000),
  })
  .superRefine((data, ctx) => {
    const birth = birthDateProblem(data.birthDate);
    if (birth) ctx.addIssue({ code: "custom", message: birth, path: ["birthDate"] });
    if (data.lifeStatus === "DECEASED" && !data.deathDate) {
      ctx.addIssue({ code: "custom", message: "تاريخ الوفاة مطلوب", path: ["deathDate"] });
    }
    const death = deathDateProblem(data.deathDate, data.birthDate);
    if (death) ctx.addIssue({ code: "custom", message: death, path: ["deathDate"] });
  })
  .transform((data) => ({
    ...data,
    deathDate: data.lifeStatus === "DECEASED" ? data.deathDate ?? null : null,
  }));

export type NewMemberInput = z.infer<typeof newMemberSchema>;
