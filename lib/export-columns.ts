// تعريف أعمدة التصدير — مشترك بين الواجهة (اختيار الأعمدة) والخادم (توليد الملف).

export interface ExportColumnDef {
  key: string;
  label: string;
  default: boolean;
}

export const EXPORT_COLUMNS: ExportColumnDef[] = [
  { key: "fullName", label: "الاسم الكامل", default: true },
  { key: "firstName", label: "الاسم", default: false },
  { key: "fatherName", label: "الأب", default: false },
  { key: "grandfatherName", label: "الجد", default: false },
  { key: "motherName", label: "اسم الأم", default: false },
  { key: "familyName", label: "العائلة", default: false },
  { key: "kunya", label: "الكنية", default: false },
  { key: "nationalId", label: "رقم الهوية", default: true },
  { key: "birthDate", label: "تاريخ الميلاد", default: true },
  { key: "age", label: "العمر", default: true },
  { key: "gender", label: "الجنس", default: false },
  { key: "lifeStatus", label: "الحالة", default: false },
  { key: "maritalStatus", label: "الحالة الاجتماعية", default: false },
  { key: "householdSize", label: "عدد أفراد الأسرة", default: false },
  { key: "phone", label: "الهاتف", default: true },
  { key: "whatsapp", label: "رقم الواتساب", default: true },
  { key: "residence", label: "مكان الإقامة (قديم)", default: false },
  { key: "country", label: "الدولة", default: true },
  { key: "districtRegion", label: "المقاطعة", default: false },
  { key: "governorate", label: "المحافظة", default: true },
  { key: "city", label: "المدينة", default: true },
  { key: "neighborhood", label: "الحي", default: false },
  { key: "educationLevel", label: "آخر شهادة", default: true },
  { key: "universitySpecialization", label: "التخصص الجامعي", default: true },
  { key: "skills", label: "المهارات", default: false },
  { key: "hobbies", label: "الهوايات", default: false },
  { key: "notes", label: "الملاحظات", default: false },
  { key: "fatherRel", label: "الأب المسجل", default: false },
  { key: "motherRel", label: "الأم المسجلة", default: false },
];

export const EXPORT_COLUMN_KEYS = EXPORT_COLUMNS.map((c) => c.key);
