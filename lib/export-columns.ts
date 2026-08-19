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
  { key: "familyName", label: "العائلة", default: false },
  { key: "nationalId", label: "رقم الهوية", default: true },
  { key: "birthDate", label: "تاريخ الميلاد", default: true },
  { key: "age", label: "العمر", default: true },
  { key: "gender", label: "الجنس", default: false },
  { key: "lifeStatus", label: "الحالة", default: false },
  { key: "phone", label: "الهاتف", default: true },
  { key: "residence", label: "مكان الإقامة", default: true },
  { key: "fatherRel", label: "الأب المسجل", default: false },
  { key: "motherRel", label: "الأم المسجلة", default: false },
];

export const EXPORT_COLUMN_KEYS = EXPORT_COLUMNS.map((c) => c.key);
