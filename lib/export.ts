import ExcelJS from "exceljs";
import { prisma } from "./db";
import { buildTree } from "./tree-service";
import { matchesFilters, type FilterCriteria, type FilterablePerson } from "./filters";
import { yearsBetween, formatDateAr, todayInTimezone } from "./age";
import { genderLabel } from "./labels";
import { parseDateOnly } from "./people";
import { educationLabel, matchingEducationLevels, type EducationLevelValue } from "./education";
import type { Prisma } from "@prisma/client";
import { compactArabicSearch } from "./arabic";
import { csvCell } from "./csv";
import { maritalStatusLabel } from "./marital";
import { householdSizesFor } from "./household";
import { getAppToday } from "./settings";

export interface ExportFilters {
  query?: string;
  gender?: "MALE" | "FEMALE" | null;
  minAge?: number | null;
  maxAge?: number | null;
  lifeStatus?: "ALIVE" | "DECEASED" | null;
  maritalStatus?: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED" | null;
  residence?: string | null;
  country?: string[];
  districtRegion?: string[];
  governorate?: string[];
  city?: string[];
  neighborhood?: string[];
  countryScope?: "all" | "inside" | "outside" | "unknown";
  includeUnknownAge?: boolean;
  /** يشمل غير المؤرشفين الذين لا يظهرون في الشجرة (أزواج/أصهار). */
  includeOutsideTree?: boolean;
  asOf?: string | null; // YYYY-MM-DD
}

interface Row {
  fullName: string;
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  motherName: string | null;
  familyName: string | null;
  kunya: string | null;
  nationalId: string | null;
  birthDate: Date | null;
  lifeStatus: "ALIVE" | "DECEASED";
  maritalStatus: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED" | null;
  deathDate: Date | null;
  phone: string | null;
  whatsapp: string | null;
  residence: string | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  educationLevel: EducationLevelValue | null;
  universitySpecialization: string | null;
  skills: string | null;
  hobbies: string | null;
  notes: string | null;
  gender: "MALE" | "FEMALE";
  ageAtRef: number | null;
  fatherRel: string | null;
  motherRel: string | null;
  householdSize: number;
}

// أعمدة تُصدَّر كنص دائمًا (حفاظًا على الأصفار البادئة والأرقام الطويلة)
const TEXT_COLUMNS = new Set(["nationalId", "phone", "whatsapp"]);

const COLUMN_LABELS: Record<string, string> = {
  fullName: "الاسم الكامل",
  firstName: "الاسم",
  fatherName: "الأب",
  grandfatherName: "الجد",
  motherName: "اسم الأم",
  familyName: "العائلة",
  kunya: "الكنية",
  nationalId: "رقم الهوية",
  birthDate: "تاريخ الميلاد",
  age: "العمر",
  gender: "الجنس",
  lifeStatus: "الحالة",
  maritalStatus: "الحالة الاجتماعية",
  householdSize: "عدد أفراد الأسرة",
  phone: "الهاتف",
  whatsapp: "رقم الواتساب",
  residence: "مكان الإقامة",
  country: "الدولة",
  districtRegion: "المقاطعة",
  governorate: "المحافظة",
  city: "المدينة",
  neighborhood: "الحي",
  educationLevel: "آخر شهادة",
  universitySpecialization: "التخصص الجامعي",
  skills: "المهارات",
  hobbies: "الهوايات",
  notes: "الملاحظات",
  fatherRel: "الأب المسجل",
  motherRel: "الأم المسجلة",
};

function refDate(asOf: string | null | undefined, today: Date): Date {
  const d = parseDateOnly(asOf ?? null);
  return d ?? today;
}

/** العمر الفعّال عند التاريخ المرجعي (عمر الوفاة للمتوفى). */
function ageAt(
  birthDate: Date | null,
  lifeStatus: "ALIVE" | "DECEASED",
  deathDate: Date | null,
  ref: Date,
): number | null {
  if (!birthDate) return null;
  if (lifeStatus === "DECEASED") {
    if (!deathDate) return null;
    return yearsBetween(birthDate, deathDate);
  }
  return yearsBetween(birthDate, ref);
}

/** يجمع الأشخاص المطابقين للفلاتر — بنفس مجموعة الشجرة ومنطق الفلاتر في الواجهة. */
export async function collectMatching(filters: ExportFilters): Promise<Row[]> {
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const ref = refDate(filters.asOf, todayInTimezone(settings?.timezone ?? "Asia/Gaza"));
  const tree = await buildTree();
  let candidates: (FilterablePerson & { id: string })[] = tree.nodes;
  if (filters.includeOutsideTree) {
    // أشخاص غير مؤرشفين خارج الشجرة (أزواج وأصهار) بعد أشخاص الشجرة
    const inTree = new Set(tree.nodes.map((n) => n.id));
    const outside = await prisma.person.findMany({
      where: { isArchived: false, id: { notIn: [...inTree] } },
      orderBy: { fullName: "asc" },
      select: {
        id: true, gender: true, birthDate: true, lifeStatus: true, maritalStatus: true, deathDate: true,
        residence: true, country: true, districtRegion: true, governorate: true,
        city: true, neighborhood: true,
      },
    });
    candidates = [...tree.nodes, ...outside];
  }
  const criteria: FilterCriteria = {
    gender: filters.gender ?? null,
    minAge: filters.minAge ?? null,
    maxAge: filters.maxAge ?? null,
    lifeStatus: filters.lifeStatus ?? null,
    maritalStatus: filters.maritalStatus ?? null,
    residence: filters.residence ?? null,
    country: filters.country ?? [],
    districtRegion: filters.districtRegion ?? [],
    governorate: filters.governorate ?? [],
    city: filters.city ?? [],
    neighborhood: filters.neighborhood ?? [],
    countryScope: filters.countryScope ?? "all",
    baseCountry: settings?.baseCountry ?? "فلسطين",
    includeUnknownAge: filters.includeUnknownAge ?? false,
    now: ref,
  };

  const matchIds = candidates
    .filter((n) =>
      matchesFilters(
        {
          gender: n.gender,
          birthDate: n.birthDate,
          lifeStatus: n.lifeStatus,
          maritalStatus: n.maritalStatus,
          deathDate: n.deathDate,
          residence: n.residence,
          country: n.country,
          districtRegion: n.districtRegion,
          governorate: n.governorate,
          city: n.city,
          neighborhood: n.neighborhood,
        },
        criteria,
      ),
    )
    .map((n) => n.id);

  if (matchIds.length === 0) return [];

  const q = filters.query?.trim();
  const text = q ? { contains: q, mode: "insensitive" as const } : null;
  const compactName = compactArabicSearch(q ?? "");
  const queryConditions: Prisma.PersonWhereInput[] = text ? [
    { fullName: text }, ...(compactName ? [{ fullNameCompactSearch: { contains: compactName } } as Prisma.PersonWhereInput] : []), { firstName: text }, { fatherName: text },
    { grandfatherName: text }, { motherName: text }, { familyName: text }, { kunya: text },
    { nationalId: text }, { phone: text }, { whatsapp: text }, { residence: text },
    { country: text }, { districtRegion: text }, { governorate: text },
    { city: text }, { neighborhood: text }, { universitySpecialization: text },
    { skills: text }, { hobbies: text }, { notes: text },
    ...(matchingEducationLevels(q ?? "").length
      ? [{ educationLevel: { in: matchingEducationLevels(q ?? "") } } as Prisma.PersonWhereInput]
      : []),
  ] : [];
  const people = await prisma.person.findMany({
    where: { id: { in: matchIds }, ...(queryConditions.length ? { OR: queryConditions } : {}) },
    include: {
      asChildLinks: {
        select: {
          parentRole: true,
          parent: { select: { fullName: true } },
        },
      },
    },
  });

  // نحافظ على ترتيب الشجرة
  const order = new Map(matchIds.map((id, i) => [id, i]));
  people.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const households = await householdSizesFor(prisma, people.map((p) => p.id));

  return people.map((p) => {
    const father = p.asChildLinks.find((l) => l.parentRole === "FATHER");
    const mother = p.asChildLinks.find((l) => l.parentRole === "MOTHER");
    return {
      fullName: p.fullName,
      firstName: p.firstName,
      fatherName: p.fatherName,
      grandfatherName: p.grandfatherName,
      motherName: p.motherName,
      familyName: p.familyName,
      kunya: p.kunya,
      nationalId: p.nationalId,
      birthDate: p.birthDate,
      lifeStatus: p.lifeStatus,
      maritalStatus: p.maritalStatus,
      deathDate: p.deathDate,
      phone: p.phone,
      whatsapp: p.whatsapp,
      residence: p.residence,
      country: p.country,
      districtRegion: p.districtRegion,
      governorate: p.governorate,
      city: p.city,
      neighborhood: p.neighborhood,
      educationLevel: p.educationLevel,
      universitySpecialization: p.universitySpecialization,
      skills: p.skills,
      hobbies: p.hobbies,
      notes: p.notes,
      gender: p.gender,
      ageAtRef: ageAt(p.birthDate, p.lifeStatus, p.deathDate, ref),
      fatherRel: father?.parent.fullName ?? null,
      motherRel: mother?.parent.fullName ?? null,
      householdSize: households.get(p.id)?.total ?? 0,
    };
  });
}

function cellValue(row: Row, key: string): string | number {
  switch (key) {
    case "fullName": return row.fullName;
    case "firstName": return row.firstName ?? "";
    case "fatherName": return row.fatherName ?? "";
    case "grandfatherName": return row.grandfatherName ?? "";
    case "motherName": return row.motherName ?? "";
    case "familyName": return row.familyName ?? "";
    case "kunya": return row.kunya ?? "";
    case "nationalId": return row.nationalId ?? "";
    case "birthDate": return formatDateAr(row.birthDate) ?? "";
    case "age": return row.ageAtRef ?? "";
    case "gender": return genderLabel(row.gender);
    case "lifeStatus": return row.lifeStatus === "ALIVE" ? "حي" : "متوفى";
    case "maritalStatus": return row.maritalStatus ? maritalStatusLabel(row.maritalStatus, row.gender) : "";
    case "householdSize": return row.householdSize;
    case "phone": return row.phone ?? "";
    case "whatsapp": return row.whatsapp ?? "";
    case "residence": return row.residence ?? "";
    case "country": return row.country ?? "";
    case "districtRegion": return row.districtRegion ?? "";
    case "governorate": return row.governorate ?? "";
    case "city": return row.city ?? "";
    case "neighborhood": return row.neighborhood ?? "";
    case "educationLevel": return educationLabel(row.educationLevel) ?? "";
    case "universitySpecialization": return row.universitySpecialization ?? "";
    case "skills": return row.skills ?? "";
    case "hobbies": return row.hobbies ?? "";
    case "notes": return row.notes ?? "";
    case "fatherRel": return row.fatherRel ?? "";
    case "motherRel": return row.motherRel ?? "";
    default: return "";
  }
}

function filtersSummary(filters: ExportFilters): string[] {
  const s: string[] = [];
  if (filters.gender) s.push(`الجنس: ${genderLabel(filters.gender)}`);
  if (filters.lifeStatus)
    s.push(`الحالة: ${filters.lifeStatus === "ALIVE" ? "حي" : "متوفى"}`);
  if (filters.maritalStatus) s.push(`الحالة الاجتماعية: ${maritalStatusLabel(filters.maritalStatus)}`);
  if (filters.minAge != null) s.push(`العمر من: ${filters.minAge}`);
  if (filters.maxAge != null) s.push(`العمر إلى: ${filters.maxAge}`);
  if (filters.residence) s.push(`الإقامة: ${filters.residence}`);
  if (filters.includeUnknownAge) s.push("يشمل مجهولي العمر");
  if (filters.includeOutsideTree) s.push("يشمل الأشخاص خارج الشجرة");
  return s;
}

export async function generateXlsx(
  rows: Row[],
  columns: string[],
  filters: ExportFilters,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "شجرة العائلة";

  const ws = wb.addWorksheet("الأشخاص", {
    views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }],
  });

  ws.columns = columns.map((key) => ({
    header: COLUMN_LABELS[key] ?? key,
    key,
    width: key === "fullName" ? 28 : key === "residence" ? 16 : 14,
    // الهاتف/الهوية كنص لحفظ الأصفار البادئة والأرقام الطويلة
    style: TEXT_COLUMNS.has(key) ? { numFmt: "@" } : undefined,
  }));

  // تنسيق صف الترويسة
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.alignment = { horizontal: "center", vertical: "middle" };
  header.height = 22;
  header.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2A6F53" } };
    c.border = { bottom: { style: "thin", color: { argb: "FF999999" } } };
  });

  for (const row of rows) {
    const values: Record<string, string | number> = {};
    for (const key of columns) values[key] = cellValue(row, key);
    ws.addRow(values);
  }

  if (rows.length > 0) {
    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: columns.length },
    };
  }

  // ورقة معلومات التصدير
  const info = wb.addWorksheet("معلومات التصدير", {
    views: [{ rightToLeft: true }],
  });
  info.columns = [{ width: 22 }, { width: 40 }];
  const ref = refDate(filters.asOf, await getAppToday());
  info.addRow(["عدد النتائج", rows.length]);
  info.addRow(["التاريخ المرجعي للعمر", formatDateAr(ref) ?? ""]);
  const summary = filtersSummary(filters);
  info.addRow(["الفلاتر", summary.length ? summary.join(" | ") : "بلا فلاتر"]);
  info.getColumn(1).font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

export function generateCsv(rows: Row[], columns: string[]): Buffer {
  const esc = csvCell;
  const lines: string[] = [];
  lines.push(columns.map((k) => esc(COLUMN_LABELS[k] ?? k)).join(","));
  for (const row of rows) {
    lines.push(columns.map((k) => esc(cellValue(row, k))).join(","));
  }
  // BOM لضمان عرض العربية في Excel
  return Buffer.from("﻿" + lines.join("\r\n"), "utf-8");
}
