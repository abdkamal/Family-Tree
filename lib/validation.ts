import { z } from "zod";

// ملاحظة: رسائل الأخطاء بالعربية لتظهر مباشرة للمستخدم عند الحاجة.

const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "صيغة التاريخ يجب أن تكون YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(s + "T00:00:00Z")), "تاريخ غير صالح");

export const genderSchema = z.enum(["MALE", "FEMALE"], {
  message: "الجنس مطلوب",
});
export const lifeStatusSchema = z.enum(["ALIVE", "DECEASED"]);
export const maritalStatusSchema = z.enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"]);
export const educationLevelSchema = z.enum([
  "PREPARATORY",
  "SECONDARY",
  "DIPLOMA",
  "BACHELOR",
  "MASTER",
  "DOCTORATE",
]);

const optionalNamePart = z
  .string()
  .trim()
  .max(150, "هذا الجزء من الاسم طويل جدًا")
  .optional()
  .nullable()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : null));

const locationPart = z
  .string()
  .trim()
  .max(120, "هذا الحقل طويل جدًا")
  .optional()
  .nullable()
  .transform((v) => (v && v.trim().length > 0 ? v.trim() : null));

export const personFieldsSchema = z
  .object({
    firstName: z
      .string()
      .trim()
      .min(1, "الاسم مطلوب")
      .max(150, "الاسم طويل جدًا"),
    fatherName: optionalNamePart,
    grandfatherName: optionalNamePart,
    motherName: optionalNamePart,
    familyName: optionalNamePart,
    gender: genderSchema,
    nationalId: z
      .string()
      .trim()
      .max(40, "رقم الهوية طويل جدًا")
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    birthDate: dateOnly.optional().nullable(),
    lifeStatus: lifeStatusSchema.default("ALIVE"),
    deathDate: dateOnly.optional().nullable(),
    maritalStatus: maritalStatusSchema.optional().nullable(),
    phone: z
      .string()
      .trim()
      .max(40, "رقم الهاتف طويل جدًا")
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    whatsapp: z
      .string()
      .trim()
      .max(40, "رقم الواتساب طويل جدًا")
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
    residence: z
      .string()
      .trim()
      .max(120, "مكان الإقامة طويل جدًا")
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    country: locationPart,
    districtRegion: locationPart,
    governorate: locationPart,
    city: locationPart,
    neighborhood: locationPart,
    kunya: z
      .string()
      .trim()
      .max(80, "الكنية طويلة جدًا")
      .optional()
      .nullable()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
    kunyaMode: z.enum(["AUTO", "MANUAL"]).optional(),
    educationLevel: educationLevelSchema.optional().nullable(),
    universitySpecialization: z
      .string()
      .trim()
      .max(200, "التخصص الجامعي طويل جدًا")
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
    skills: z
      .string()
      .trim()
      .max(2000, "المهارات طويلة جدًا")
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
    hobbies: z
      .string()
      .trim()
      .max(2000, "الهوايات طويلة جدًا")
      .optional()
      .nullable()
      .transform((v) => (v === undefined ? undefined : v && v.length > 0 ? v : null)),
    notes: z
      .string()
      .trim()
      .max(4000, "الملاحظات طويلة جدًا")
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
  });

export const personCreateSchema = personFieldsSchema
  .refine(
    (d) =>
      !(d.birthDate && d.deathDate) ||
      Date.parse(d.deathDate + "T00:00:00Z") >=
        Date.parse(d.birthDate + "T00:00:00Z"),
    { message: "تاريخ الوفاة لا يمكن أن يسبق تاريخ الميلاد", path: ["deathDate"] },
  );

export const personUpdateSchema = personCreateSchema;

export const relationshipCreateSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("PARENT"),
    // الشخص الذي نضيف له والدًا
    personId: z.string().uuid(),
    // الوالد (موجود مسبقًا)
    relatedId: z.string().uuid(),
  }),
  z.object({
    type: z.literal("CHILD"),
    // الوالد الذي نضيف له طفلًا موجودًا
    personId: z.string().uuid(),
    relatedId: z.string().uuid(),
    // هل هذا الوالد أب أم أم لهذا الطفل
    parentRole: z.enum(["FATHER", "MOTHER"]).optional(),
    // هل نجعل هذا الوالد هو الأب الشجري للطفل
    setAsTreeParent: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("SPOUSE"),
    personId: z.string().uuid(),
    relatedId: z.string().uuid(),
  }),
  z.object({
    type: z.literal("SIBLING"),
    personId: z.string().uuid(),
    relatedId: z.string().uuid(),
  }),
]);

export const relationshipActionSchema = z
  .object({
    action: z.enum(["add-child", "add-parent", "add-spouse", "add-sibling"]),
    // استبدال الأب/الأم الحالي عند إضافة والد (لتصحيح ربط خاطئ)
    replace: z.boolean().optional(),
    personId: z.string().uuid(),
    mode: z.enum(["existing", "new"]),
    relatedId: z.string().uuid().optional(),
    person: personCreateSchema.optional(),
    setAsTreeParent: z.boolean().optional(),
  })
  .refine((d) => (d.mode === "existing" ? !!d.relatedId : !!d.person), {
    message: "بيانات العلاقة غير مكتملة",
  });

export const bulkChildrenSchema = z.object({
  parentId: z.string().uuid(),
  // والد ثانٍ اختياري (مثل الأم عند الإضافة من الأب) يُربط لكل الأبناء
  secondaryParentId: z.string().uuid().nullable().optional(),
  // أجزاء اسم مشتركة تُطبَّق على كل الأبناء ما لم يُخصَّص الصف
  shared: z
    .object({
      fatherName: optionalNamePart,
      grandfatherName: optionalNamePart,
      familyName: optionalNamePart,
    })
    .optional(),
  children: z.array(personCreateSchema).min(1, "أضف طفلًا واحدًا على الأقل").max(50, "الحد الأقصى 50 طفلًا في الدفعة"),
});

export const loginSchema = z.object({
  username: z.string().trim().min(1, "اسم المستخدم مطلوب").max(60),
  password: z.string().min(1, "كلمة المرور مطلوبة").max(200),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, "كلمة المرور الحالية مطلوبة").max(200),
  newPassword: z
    .string()
    .min(10, "كلمة المرور الجديدة يجب ألا تقل عن 10 أحرف")
    .max(200),
});

export const userCreateSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "اسم المستخدم يجب ألا يقل عن 3 أحرف")
    .max(60)
    .regex(/^[A-Za-z0-9_.-]+$/, "اسم المستخدم: أحرف لاتينية وأرقام و . _ - فقط"),
  password: z.string().min(10, "كلمة المرور يجب ألا تقل عن 10 أحرف").max(200),
  role: z.enum(["ADMIN", "VIEWER"]),
});

export const userUpdateSchema = z.object({
  role: z.enum(["ADMIN", "VIEWER"]).optional(),
  isActive: z.boolean().optional(),
  newPassword: z
    .string()
    .min(10, "كلمة المرور يجب ألا تقل عن 10 أحرف")
    .max(200)
    .optional(),
});

export const exportFiltersSchema = z.object({
  query: z.string().trim().max(150).optional(),
  gender: z.enum(["MALE", "FEMALE"]).nullable().optional(),
  minAge: z.number().int().min(0).max(200).nullable().optional(),
  maxAge: z.number().int().min(0).max(200).nullable().optional(),
  lifeStatus: z.enum(["ALIVE", "DECEASED"]).nullable().optional(),
  maritalStatus: maritalStatusSchema.nullable().optional(),
  residence: z.string().max(120).nullable().optional(),
  country: z.array(z.string().max(120)).optional(),
  districtRegion: z.array(z.string().max(120)).optional(),
  governorate: z.array(z.string().max(120)).optional(),
  city: z.array(z.string().max(120)).optional(),
  neighborhood: z.array(z.string().max(120)).optional(),
  // داخل/خارج الدولة الأساسية/غير معروف
  countryScope: z.enum(["all", "inside", "outside", "unknown"]).optional(),
  includeUnknownAge: z.boolean().optional(),
  includeOutsideTree: z.boolean().optional(),
  asOf: dateOnly.nullable().optional(),
});

export const exportRequestSchema = z.object({
  format: z.enum(["xlsx", "csv"]),
  columns: z.array(z.string()).min(1).max(30),
  filters: exportFiltersSchema.default({}),
});

const cardColorsSchema = z
  .object({
    deceased: z.string().max(32),
    child: z.string().max(32),
    female: z.string().max(32),
    insidePalestine: z.string().max(32),
    default: z.string().max(32),
    deceasedEnabled: z.boolean().optional(),
    childEnabled: z.boolean().optional(),
    femaleEnabled: z.boolean().optional(),
    insidePalestineEnabled: z.boolean().optional(),
  })
  .partial();

export const settingsUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  timezone: z.string().trim().min(1).max(60).optional(),
  rootPersonId: z.string().uuid().nullable().optional(),
  familyName: z
    .string()
    .trim()
    .max(120)
    .optional()
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
  baseCountry: z.string().trim().min(1).max(80).optional(),
  cardColors: cardColorsSchema.nullable().optional(),
  publicFormEnabled: z.boolean().optional(),
  publicFormMessage: z
    .string()
    .trim()
    .max(500, "الرسالة طويلة جدًا")
    .optional()
    .nullable()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : null)),
});

export type PersonInput = z.infer<typeof personCreateSchema>;
export type RelationshipInput = z.infer<typeof relationshipCreateSchema>;
