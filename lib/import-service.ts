import ExcelJS from "exceljs";
import { Readable } from "node:stream";
import type { Person } from "@prisma/client";
import { prisma } from "./db";
import { createPerson, updatePerson, personToInput } from "./people";
import { AppError } from "./api";
import { personCreateSchema, type PersonInput } from "./validation";
import type { MaritalStatus } from "@prisma/client";
import { buildPersonDisplayName } from "./names";
import { normalizeArabicName } from "./arabic";
import { recomputeKunyaFor } from "./kunya-service";
import { linkParentChild } from "./relations";
import { attachUnderTreeParent, treeChainReaches } from "./tree-attach";
import { nameKey, suggestFathers, type FatherSuggestion, type LineagePerson } from "./import-lineage";

/** يُرفع عند تغيير أعمدة القالب؛ القوالب الأقدم تُقبل مع تنبيه. */
export const TEMPLATE_VERSION = "1.4";

export const IMPORT_COLUMNS = [
  "الاسم", "الأب", "الجد", "اسم الأم", "العائلة", "الكنية", "الجنس", "رقم الهوية",
  "تاريخ الميلاد", "الحالة", "الحالة الاجتماعية", "تاريخ الوفاة", "رقم الجوال", "رقم الواتساب",
  "الدولة", "المقاطعة", "المحافظة", "المدينة", "الحي", "ملاحظات",
] as const;
type ImportColumn = (typeof IMPORT_COLUMNS)[number];

const REQUIRED_COLUMNS: ImportColumn[] = ["الاسم", "الجنس"];
const DATE_COLUMNS = new Set<string>(["تاريخ الميلاد", "تاريخ الوفاة"]);
const TEXT_COLUMNS: ImportColumn[] = ["رقم الهوية", "رقم الجوال", "رقم الواتساب"];

/** عناوين بديلة شائعة في النماذج (تُقارن بعد توحيد الهمزات والياء والمسافات). */
const HEADER_ALIASES: Record<string, ImportColumn> = {
  "الاسم الأول": "الاسم",
  "اسم الأب": "الأب",
  "اسم الجد": "الجد",
  "الأم": "اسم الأم",
  "اسم العائلة": "العائلة",
  "رقم الهاتف": "رقم الجوال",
  "الهاتف": "رقم الجوال",
  "الجوال": "رقم الجوال",
  "واتساب": "رقم الواتساب",
  "الواتساب": "رقم الواتساب",
  "تاريخ الولادة": "تاريخ الميلاد",
  "الميلاد": "تاريخ الميلاد",
  "الوفاة": "تاريخ الوفاة",
  "الملاحظات": "ملاحظات",
};
const HEADER_LOOKUP = new Map<string, ImportColumn>([
  ...IMPORT_COLUMNS.map((c) => [nameKey(c), c] as const),
  ...Object.entries(HEADER_ALIASES).map(([alias, c]) => [nameKey(alias), c] as const),
]);

/** حقل النظام المقابل لكل عمود (لمراجعة الحقول عند تحديث شخص موجود). */
const FIELD_BY_COLUMN: Record<ImportColumn, keyof PersonInput> = {
  "الاسم": "firstName", "الأب": "fatherName", "الجد": "grandfatherName", "اسم الأم": "motherName",
  "العائلة": "familyName", "الكنية": "kunya", "الجنس": "gender", "رقم الهوية": "nationalId",
  "تاريخ الميلاد": "birthDate", "الحالة": "lifeStatus", "الحالة الاجتماعية": "maritalStatus", "تاريخ الوفاة": "deathDate",
  "رقم الجوال": "phone", "رقم الواتساب": "whatsapp", "الدولة": "country", "المقاطعة": "districtRegion",
  "المحافظة": "governorate", "المدينة": "city", "الحي": "neighborhood", "ملاحظات": "notes",
};

const GENDER_VALUES = new Map<string, PersonInput["gender"]>([
  [nameKey("ذكر"), "MALE"], [nameKey("أنثى"), "FEMALE"], ["male", "MALE"], ["female", "FEMALE"],
]);
const LIFE_VALUES = new Map<string, PersonInput["lifeStatus"]>([
  ...["حي", "حية", "على قيد الحياة"].map((v) => [nameKey(v), "ALIVE"] as const),
  ...["متوفى", "متوفاة", "متوفية", "ميت", "ميتة", "مرحوم", "مرحومة"].map((v) => [nameKey(v), "DECEASED"] as const),
  ["alive", "ALIVE"], ["deceased", "DECEASED"],
]);
const MARITAL_VALUES = new Map<string, MaritalStatus>([
  [nameKey("أعزب"), "SINGLE"], [nameKey("عزباء"), "SINGLE"], ["single", "SINGLE"],
  [nameKey("متزوج"), "MARRIED"], [nameKey("متزوجة"), "MARRIED"], ["married", "MARRIED"],
  [nameKey("مطلق"), "DIVORCED"], [nameKey("مطلقة"), "DIVORCED"], ["divorced", "DIVORCED"],
  [nameKey("أرمل"), "WIDOWED"], [nameKey("أرملة"), "WIDOWED"], ["widowed", "WIDOWED"],
]);

export type Candidate = { id: string; fullName: string; birthDate: string | null; nationalId: string | null };
export type ImportRow = {
  _row: number;
  status: string;
  candidates: Candidate[];
  values: Record<string, string>;
  requiresChoice: boolean;
  /** أسباب رفض الصف (تُعرض قبل الاعتماد؛ الصف لا يُكتب). */
  errors: string[];
  father: FatherSuggestion | null;
  /** الشخص المطابق بقوة (بالهوية)؛ يُحدَّد من الخادم لا من ترتيب المرشحين. */
  matchedId: string | null;
};

// ---------------------------------------------------------------- قراءة الخلايا

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** رقم تسلسلي لتاريخ Excel (أيام منذ 1899-12-30). */
function excelSerialToIso(n: number): string | null {
  if (!(n > 0 && n < 100000)) return null;
  return iso(new Date(Math.round((n - 25569) * 86400000)));
}

/** نص نظيف؛ الشرطة وحدها ("-") تعني فراغًا في النماذج. */
function cleanText(value: unknown): string {
  const t = String(value ?? "").replace(/\s+/g, " ").trim();
  return /^[-–—_.]+$/.test(t) ? "" : t;
}

/**
 * يقرأ قيمة الخلية كما يقصدها المستخدم.
 * خلايا التاريخ الحقيقية في Excel تُحوَّل إلى YYYY-MM-DD (لا إلى نص العرض الإنجليزي للتاريخ).
 */
function readCell(cell: ExcelJS.Cell, isDate: boolean): string {
  let v: unknown = cell.value;
  if (v && typeof v === "object" && "result" in v) v = (v as { result: unknown }).result;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : iso(v);
  if (isDate && typeof v === "number") return excelSerialToIso(v) ?? String(v);
  let text: string;
  try {
    text = cell.text;
  } catch {
    text = String(v ?? "");
  }
  return cleanText(text);
}

/** يوحّد تاريخًا نصيًا إلى YYYY-MM-DD دون قلب اليوم والشهر بصمت. */
export function normalizeImportDate(raw: string): { value: string | null; error?: string } {
  const s = raw.trim();
  if (!s) return { value: null };
  const valid = (y: number, m: number, d: number) => {
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
      ? iso(date)
      : null;
  };
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const v = valid(+m[1]!, +m[2]!, +m[3]!);
    return v ? { value: v } : { value: null, error: `تاريخ غير صالح: «${s}»` };
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = +m[1]!, b = +m[2]!, y = +m[3]!;
    let v: string | null = null;
    if (a === b || (a > 12 && b <= 12)) v = valid(y, b, a); // يوم/شهر
    else if (b > 12 && a <= 12) v = valid(y, a, b); // شهر/يوم
    else return { value: null, error: `تاريخ ملتبس «${s}» (لا يُعرف اليوم من الشهر) — اكتبه بصيغة YYYY-MM-DD` };
    return v ? { value: v } : { value: null, error: `تاريخ غير صالح: «${s}»` };
  }
  if (/^\d{4}$/.test(s)) return { value: null, error: `سنة فقط «${s}» — أدخل تاريخًا كاملًا بصيغة YYYY-MM-DD` };
  return { value: null, error: `صيغة تاريخ غير معروفة «${s}» — استخدم YYYY-MM-DD` };
}

/** يبني مدخلات الشخص من قيم الصف ويتحقق منها بنفس قواعد النظام. */
export function buildRowInput(values: Record<string, string>): { input: PersonInput | null; errors: string[] } {
  const errors: string[] = [];

  const genderRaw = values["الجنس"] ?? "";
  const gender = GENDER_VALUES.get(nameKey(genderRaw).toLowerCase());
  if (!genderRaw) errors.push("الجنس مطلوب (ذكر/أنثى)");
  else if (!gender) errors.push(`قيمة الجنس غير معروفة: «${genderRaw}» (استخدم ذكر/أنثى)`);

  const lifeRaw = values["الحالة"] ?? "";
  const lifeStatus = lifeRaw ? LIFE_VALUES.get(nameKey(lifeRaw).toLowerCase()) : "ALIVE";
  if (lifeRaw && !lifeStatus) errors.push(`قيمة الحالة غير معروفة: «${lifeRaw}» (استخدم حي/متوفى)`);

  const maritalRaw = values["الحالة الاجتماعية"] ?? "";
  const maritalStatus = maritalRaw ? MARITAL_VALUES.get(nameKey(maritalRaw).toLowerCase()) : undefined;
  if (maritalRaw && !maritalStatus) errors.push(`قيمة الحالة الاجتماعية غير معروفة: «${maritalRaw}»`);

  const birth = normalizeImportDate(values["تاريخ الميلاد"] ?? "");
  if (birth.error) errors.push(`تاريخ الميلاد: ${birth.error}`);
  const death = normalizeImportDate(values["تاريخ الوفاة"] ?? "");
  if (death.error) errors.push(`تاريخ الوفاة: ${death.error}`);

  const text = (col: ImportColumn) => (values[col] ? values[col] : null);
  const kunya = text("الكنية");
  const parsed = personCreateSchema.safeParse({
    firstName: values["الاسم"] ?? "",
    fatherName: text("الأب"),
    grandfatherName: text("الجد"),
    motherName: text("اسم الأم"),
    familyName: text("العائلة"),
    kunya,
    // كنية مكتوبة في الملف تُثبَّت يدويًا حتى لا يستبدلها الحساب التلقائي
    kunyaMode: kunya ? "MANUAL" : "AUTO",
    gender: gender ?? "MALE",
    nationalId: text("رقم الهوية"),
    birthDate: birth.value,
    lifeStatus: lifeStatus ?? "ALIVE",
    ...(maritalStatus ? { maritalStatus } : {}),
    deathDate: death.value,
    phone: text("رقم الجوال"),
    whatsapp: text("رقم الواتساب"),
    residence: null,
    country: text("الدولة"),
    districtRegion: text("المقاطعة"),
    governorate: text("المحافظة"),
    city: text("المدينة"),
    neighborhood: text("الحي"),
    notes: text("ملاحظات"),
  });
  if (!parsed.success) errors.push(...parsed.error.issues.map((i) => i.message));

  const unique = [...new Set(errors)];
  return { input: unique.length || !parsed.success ? null : parsed.data, errors: unique };
}

// ---------------------------------------------------------------- القالب

export async function templateBuffer() {
  const wb = new ExcelJS.Workbook();
  wb.creator = "شجرة العائلة";
  const ws = wb.addWorksheet("الأشخاص", { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  ws.addRow([...IMPORT_COLUMNS]);
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2A6F53" } }));
  IMPORT_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.length > 8 ? 18 : 14));
  for (const c of TEXT_COLUMNS) ws.getColumn(IMPORT_COLUMNS.indexOf(c) + 1).numFmt = "@";
  for (const c of DATE_COLUMNS) ws.getColumn(IMPORT_COLUMNS.indexOf(c as ImportColumn) + 1).numFmt = "yyyy-mm-dd";

  const info = wb.addWorksheet("تعليمات", { views: [{ rightToLeft: true }] });
  info.addRows([
    ["template_version", TEMPLATE_VERSION],
    ["الحقول المطلوبة", "الاسم، الجنس"],
    ["الجنس", "ذكر / أنثى"],
    ["الحالة", "حي / متوفى (تُقبل متوفي ومتوفاة)"],
    ["الحالة الاجتماعية", "أعزب/عزباء أو متزوج/متزوجة أو مطلق/مطلقة أو أرمل/أرملة. القيمة المكتوبة تُثبَّت يدويًا. الخانة الفارغة تُترك للقاعدة التلقائية ولا تُثبَّت."],
    ["التاريخ", "YYYY-MM-DD، أو خلية تاريخ من Excel. التاريخ الملتبس (مثل 03/04/1990) يُرفض مع توضيح"],
    ["رقم الهوية والجوال", "نص — تُحفظ الأصفار البادئة مثل 00970"],
    ["خانة فارغة", "اتركها فارغة أو ضع «-»"],
    ["اسم الأم", "الاسم الأول للأم؛ يساعد على تجميع الإخوة وربطهم بالأب"],
    ["ربط الأب", "يقترح النظام الأب من سلسلة الاسم (الأب/الجد/العائلة) ثم العمر ثم المكان، وتعتمده في المراجعة"],
    ["مراجعة المطابقة", "لا يُكتب شيء قبل الاعتماد، والاسم وحده لا يحدّث شخصًا موجودًا"],
  ]);
  info.getColumn(1).width = 22;
  info.getColumn(2).width = 90;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------------------------------------------------------------- المعاينة

const personLabel = (p: { fullName: string; birthDate: string | null; place?: string | null }) =>
  [p.fullName, p.birthDate?.slice(0, 4), p.place].filter(Boolean).join(" — ");

/** الحد الأقصى لحجم ملف الاستيراد (xlsx مضغوط؛ يمنع قنابل الضغط الكبيرة). */
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 5000;

export async function parseImport(file: File) {
  if (file.size > MAX_IMPORT_BYTES) throw new AppError("حجم الملف أكبر من 10 ميغابايت", 413);
  const wb = new ExcelJS.Workbook();
  const buf = Buffer.from(await file.arrayBuffer());
  if (file.name.toLowerCase().endsWith(".csv")) await wb.csv.read(Readable.from(buf) as never);
  else await wb.xlsx.load(buf as never);
  const ws = wb.getWorksheet("الأشخاص") ?? wb.worksheets[0];
  if (!ws) throw new AppError("الملف فارغ");

  let fileTemplateVersion = null as string | null;
  wb.getWorksheet("تعليمات")?.eachRow((row) => {
    if (cleanText(row.getCell(1).text) === "template_version") fileTemplateVersion = cleanText(row.getCell(2).text);
  });

  const rawHeaders = (ws.getRow(1).values as unknown[]).slice(1).map(cleanText);
  const headers = rawHeaders.map((h) => HEADER_LOOKUP.get(nameKey(h)) ?? h);
  const unknown = headers.filter((h) => !IMPORT_COLUMNS.includes(h as ImportColumn) && h);
  const missing = REQUIRED_COLUMNS.filter((h) => !headers.includes(h));
  if (missing.length) {
    return { headers, unknown, missing, rows: [] as ImportRow[], templateVersion: TEMPLATE_VERSION, fileTemplateVersion };
  }

  if (ws.rowCount > MAX_IMPORT_ROWS + 1) {
    throw new AppError(`الحد الأقصى ${MAX_IMPORT_ROWS} صف في الملف الواحد`, 413);
  }
  const rows: ImportRow[] = [];
  ws.eachRow((row, num) => {
    if (num === 1) return;
    const values: Record<string, string> = {};
    let any = false;
    headers.forEach((h, i) => {
      if (!IMPORT_COLUMNS.includes(h as ImportColumn)) return;
      const v = readCell(row.getCell(i + 1), DATE_COLUMNS.has(h));
      values[h] = v;
      if (v) any = true;
    });
    if (!any) return;
    const { input, errors } = buildRowInput(values);
    // نعرض التواريخ بالصيغة الموحّدة التي ستُحفظ
    if (input) {
      values["تاريخ الميلاد"] = input.birthDate ?? "";
      values["تاريخ الوفاة"] = input.deathDate ?? "";
    }
    rows.push({
      _row: num,
      status: errors.length ? "خطأ في البيانات" : "شخص جديد",
      candidates: [],
      values,
      requiresChoice: false,
      errors,
      father: null,
      matchedId: null,
    });
  });

  // تكرار رقم الهوية داخل الملف
  const byId = new Map<string, ImportRow[]>();
  for (const r of rows) {
    const id = r.values["رقم الهوية"];
    if (id) byId.set(id, [...(byId.get(id) ?? []), r]);
  }
  for (const dup of byId.values()) {
    if (dup.length < 2) continue;
    for (const r of dup) {
      r.status = "تعارض: هوية مكررة داخل الملف";
      r.requiresChoice = true;
    }
  }

  // المطابقة مع الأشخاص الموجودين (بالهوية، ثم بالاسم الكامل المطبّع)
  const matchedPerson = new Map<number, string>();
  const searchOf = (r: ImportRow) => normalizeArabicName(buildPersonDisplayName({
    firstName: r.values["الاسم"], fatherName: r.values["الأب"],
    grandfatherName: r.values["الجد"], familyName: r.values["العائلة"],
  }));
  // استعلام واحد لكل الصفوف (بدل استعلام لكل صف)
  const lookupRows = rows.filter((r) => !r.errors.length && !r.status.startsWith("تعارض"));
  const lookupIds = [...new Set(lookupRows.map((r) => r.values["رقم الهوية"]).filter((v): v is string => !!v))];
  const lookupSearches = [...new Set(lookupRows.map(searchOf))];
  const existingPeople = lookupRows.length
    ? await prisma.person.findMany({
        where: { isArchived: false, OR: [...(lookupIds.length ? [{ nationalId: { in: lookupIds } }] : []), { fullNameSearch: { in: lookupSearches } }] },
        select: { id: true, fullName: true, fullNameSearch: true, birthDate: true, nationalId: true },
      })
    : [];
  const byNationalId = new Map<string, typeof existingPeople>();
  const bySearch = new Map<string, typeof existingPeople>();
  for (const p of existingPeople) {
    if (p.nationalId) byNationalId.set(p.nationalId, [...(byNationalId.get(p.nationalId) ?? []), p]);
    bySearch.set(p.fullNameSearch, [...(bySearch.get(p.fullNameSearch) ?? []), p]);
  }
  for (const r of lookupRows) {
    const id = r.values["رقم الهوية"];
    const dob = r.values["تاريخ الميلاد"];
    const search = searchOf(r);
    const merged = new Map<string, (typeof existingPeople)[number]>();
    for (const p of [...(id ? byNationalId.get(id) ?? [] : []), ...(bySearch.get(search) ?? [])]) merged.set(p.id, p);
    const found = [...merged.values()].slice(0, 10);
    // مطابقات الهوية أولًا ليكون ترتيب المرشحين ثابتًا
    found.sort((a, b) => Number(!!id && b.nationalId === id) - Number(!!id && a.nationalId === id));
    r.candidates = found.map((c) => ({ id: c.id, fullName: c.fullName, nationalId: c.nationalId, birthDate: c.birthDate ? iso(c.birthDate) : null }));
    const idMatches = id ? found.filter((c) => c.nationalId === id) : [];
    if (idMatches.length > 1) {
      r.status = "تعارض: رقم الهوية مكرر في قاعدة البيانات";
      r.requiresChoice = true;
    } else if (idMatches.length === 1) {
      const c = idMatches[0]!;
      const cDob = c.birthDate ? iso(c.birthDate) : null;
      if (c.fullNameSearch !== search || (dob && cDob && cDob !== dob)) {
        r.status = "تعارض يحتاج مراجعة";
        r.requiresChoice = true;
      } else {
        r.status = "مطابقة قوية بالهوية";
        matchedPerson.set(r._row, c.id);
        r.matchedId = c.id;
      }
    } else if (found.length > 1) {
      r.status = "عدة مطابقات محتملة";
      r.requiresChoice = true;
    } else if (found.length === 1) {
      const cDob = found[0]!.birthDate ? iso(found[0]!.birthDate) : null;
      r.status = dob && cDob === dob ? "مطابقة محتملة: الاسم وتاريخ الميلاد" : "مطابقة محتملة بالاسم";
      r.requiresChoice = true;
    }
  }

  // اقتراح الأب: سجلات الملف + ذكور النظام
  const valid = rows.filter((r) => !r.errors.length && !r.status.startsWith("تعارض"));
  const keyOf = (r: ImportRow) => (matchedPerson.has(r._row) ? `person:${matchedPerson.get(r._row)}` : `row:${r._row}`);
  const fileLineage: LineagePerson[] = valid.map((r) => {
    const fullName = buildPersonDisplayName({
      firstName: r.values["الاسم"], fatherName: r.values["الأب"],
      grandfatherName: r.values["الجد"], familyName: r.values["العائلة"],
    });
    const birthDate = r.values["تاريخ الميلاد"] || null;
    const place = r.values["الحي"] || r.values["المدينة"] || null;
    return {
      key: keyOf(r),
      firstName: r.values["الاسم"] || null,
      fatherName: r.values["الأب"] || null,
      grandfatherName: r.values["الجد"] || null,
      familyName: r.values["العائلة"] || null,
      motherName: r.values["اسم الأم"] || null,
      gender: GENDER_VALUES.get(nameKey(r.values["الجنس"] ?? "").toLowerCase()) ?? "MALE",
      birthDate,
      neighborhood: r.values["الحي"] || null,
      city: r.values["المدينة"] || null,
      label: `${personLabel({ fullName, birthDate, place })} (صف ${r._row})`,
    };
  });
  const usedKeys = new Set(fileLineage.map((p) => p.key));
  const dbMen = await prisma.person.findMany({
    where: { isArchived: false, gender: "MALE" },
    select: { id: true, fullName: true, firstName: true, fatherName: true, grandfatherName: true, familyName: true, birthDate: true, neighborhood: true, city: true },
  });
  const dbLineage: LineagePerson[] = dbMen
    .filter((p) => !usedKeys.has(`person:${p.id}`))
    .map((p) => {
      const birthDate = p.birthDate ? iso(p.birthDate) : null;
      return {
        key: `person:${p.id}`,
        firstName: p.firstName, fatherName: p.fatherName, grandfatherName: p.grandfatherName,
        familyName: p.familyName, gender: "MALE" as const, birthDate,
        neighborhood: p.neighborhood, city: p.city,
        label: `${personLabel({ fullName: p.fullName, birthDate, place: p.neighborhood || p.city })} (موجود في النظام)`,
      };
    });
  const suggestions = suggestFathers(fileLineage, [...fileLineage, ...dbLineage]);

  // لا نقترح أبًا لشخص موجود لديه أب مسجّل بالفعل
  const withFather = new Set(
    (await prisma.parentChild.findMany({
      where: { parentRole: "FATHER", childId: { in: [...matchedPerson.values()] } },
      select: { childId: true },
    })).map((l) => l.childId),
  );
  for (const r of valid) {
    const existing = matchedPerson.get(r._row);
    r.father = existing && withFather.has(existing)
      ? { status: "none", reason: "لديه أب مسجّل في النظام", preselect: false, ref: null, candidates: [] }
      : suggestions.get(keyOf(r)) ?? null;
  }

  return { headers, unknown, missing, rows, templateVersion: TEMPLATE_VERSION, fileTemplateVersion };
}

// ---------------------------------------------------------------- الاعتماد

export type Approval = {
  rowNumber?: number;
  row: Record<string, string>;
  existingId?: string;
  approvedFields?: Record<string, boolean>;
  skip?: boolean;
  /** "row:<رقم الصف>" أو "person:<uuid>" — الأب المعتمد من المراجعة. */
  fatherRef?: string | null;
};
export type ImportError = { row: number | null; message: string };

/** يبدأ من بيانات الشخص الحالية ويطبّق فقط الحقول المعتمدة غير الفارغة (لا يمحو بيانات غير واردة). */
function mergeApproved(old: Person, incoming: PersonInput, row: Record<string, string>, approved: Record<string, boolean>): PersonInput {
  const base = personToInput(old) as Record<string, unknown>;
  // خانة الحالة الاجتماعية الفارغة لا تُرسل، فلا تُثبَّت يدويًا.
  delete base.maritalStatus;
  for (const column of IMPORT_COLUMNS) {
    const field = FIELD_BY_COLUMN[column];
    if (!approved[field] || !row[column]) continue;
    base[field] = (incoming as Record<string, unknown>)[field];
    if (field === "kunya") base.kunyaMode = "MANUAL";
  }
  return base as PersonInput;
}

function resolveRef(ref: string, idByRow: Map<number, string>): string | null {
  const row = ref.match(/^row:(\d+)$/);
  if (row) return idByRow.get(Number(row[1])) ?? null;
  const person = ref.match(/^person:([0-9a-f-]{36})$/i);
  return person ? person[1]! : null;
}

export async function approveImport(adminId: string, filename: string, items: Approval[]) {
  let created = 0, updated = 0, skipped = 0, linked = 0;
  const errors: ImportError[] = [];
  const prepared = items.map((item) => ({ item, ...buildRowInput(item.row ?? {}) }));

  await prisma.$transaction(async (tx) => {
    // 1) إنشاء/تحديث الأشخاص
    const idByRow = new Map<number, string>();
    // الأشخاص الذين نجحت خطوة 1 لهم فقط (لا نربط صفًّا فشل إنشاؤه/تحديثه)
    const childByItem = new Map<Approval, string>();
    for (const p of prepared) {
      const rowNo = p.item.rowNumber ?? null;
      if (p.item.skip) { skipped++; continue; }
      if (!p.input) { errors.push({ row: rowNo, message: p.errors.join("، ") }); continue; }
      try {
        if (p.item.existingId) {
          const old = await tx.person.findUnique({ where: { id: p.item.existingId } });
          if (!old || old.isArchived) { errors.push({ row: rowNo, message: "الشخص المستهدف لم يعد موجودًا" }); continue; }
          await updatePerson(old.id, mergeApproved(old, p.input, p.item.row, p.item.approvedFields ?? {}), tx);
          updated++;
          childByItem.set(p.item, old.id);
          if (rowNo !== null) idByRow.set(rowNo, old.id);
        } else {
          const person = await createPerson(p.input, { isBranchRoot: true }, tx);
          created++;
          childByItem.set(p.item, person.id);
          if (rowNo !== null) idByRow.set(rowNo, person.id);
        }
      } catch (e) {
        // أخطاء التحقق المعروفة تُسجَّل للصف؛ غير المتوقعة تلغي الاعتماد كله برسالة واضحة
        if (e instanceof AppError) { errors.push({ row: rowNo, message: e.message }); continue; }
        throw e;
      }
    }

    // 2) ربط الآباء المعتمدين (بعد وجود كل الأشخاص)
    const fathers = new Set<string>();
    for (const p of prepared) {
      const rowNo = p.item.rowNumber ?? null;
      if (!p.item.fatherRef || p.item.skip || !p.input) continue;
      const childId = childByItem.get(p.item);
      if (!childId) continue; // فشل إنشاء الشخص نفسه وسُجّل سببه
      const fatherId = resolveRef(p.item.fatherRef, idByRow);
      if (!fatherId) {
        errors.push({ row: rowNo, message: "ربط الأب: الأب المقترح لم يُستورد، فلم يُربط به" });
        continue;
      }
      try {
        const father = await tx.person.findUnique({ where: { id: fatherId }, select: { gender: true, isArchived: true } });
        if (!father || father.isArchived) throw new AppError("الأب المقترح غير موجود");
        if (father.gender !== "MALE") throw new AppError("الأب المقترح ليس ذكرًا");
        await linkParentChild(tx, fatherId, childId, "FATHER");
        const child = await tx.person.findUnique({ where: { id: childId }, select: { treeParentId: true } });
        // يرقّي الأب إلى جذر فرع إن لم يكن مرئيًا حتى لا تختفي السلسلة
        if (!child?.treeParentId && !(await treeChainReaches(tx, fatherId, childId))) {
          await attachUnderTreeParent(tx, childId, fatherId);
        }
        fathers.add(fatherId);
        linked++;
      } catch (e) {
        if (e instanceof AppError) { errors.push({ row: rowNo, message: `ربط الأب: ${e.message}` }); continue; }
        throw e;
      }
    }
    for (const f of fathers) await recomputeKunyaFor(f, tx);

    await tx.importBatch.create({
      data: {
        filename, adminUserId: adminId, rowCount: items.length, newPeople: created, updatedPeople: updated,
        skipped, conflicts: errors.length, status: errors.length ? "COMPLETED_WITH_CONFLICTS" : "COMPLETED",
      },
    });
  }, { timeout: 300_000, maxWait: 15_000 });

  return { created, updated, skipped, linked, conflicts: errors.length, errors: errors.slice(0, 500) };
}
