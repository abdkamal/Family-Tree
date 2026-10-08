import { Prisma, type Person } from "@prisma/client";
import { prisma } from "./db";
import { toISODate } from "./age";
import { AppError } from "./api";
import {
  normalizeArabicName,
  compactArabicSearch,
  normalizePhone,
  normalizeNationalId,
} from "./arabic";
import { buildPersonDisplayName, normalizeNamePart } from "./names";
import type { PersonInput } from "./validation";
import { maritalFieldsForCreate, maritalFieldsForUpdate } from "./marital";
import { nationalIdProblem, phoneProblem } from "./contact";

export type Db = Prisma.TransactionClient | typeof prisma;

/** يحوّل نص تاريخ YYYY-MM-DD إلى Date عند منتصف ليل UTC (Date-only). */
export function parseDateOnly(s: string | null | undefined): Date | null {
  if (!s) return null;
  return new Date(s + "T00:00:00.000Z");
}

/**
 * دمج تعديل الشبكة: الحقول المرسلة فوق الحالية.
 * الحالة الاجتماعية تُرسل فقط إذا عدّلها المدير، وإلا تُحذف ليبقى العلم كما هو.
 */
export function personPatchInput(existing: Person, raw: Record<string, unknown>): Record<string, unknown> {
  const patch = { ...raw };
  delete patch.partial;
  const body: Record<string, unknown> = { ...personToInput(existing), ...patch };
  if (!Object.prototype.hasOwnProperty.call(patch, "maritalStatus")) delete body.maritalStatus;
  return body;
}

/** يحوّل شخصًا محفوظًا إلى مدخلات (لدمج تعديل جزئي فوق بياناته الحالية). */
export function personToInput(p: Person): PersonInput {
  return {
    firstName: p.firstName ?? p.fullName, fatherName: p.fatherName, grandfatherName: p.grandfatherName,
    motherName: p.motherName, familyName: p.familyName, gender: p.gender, nationalId: p.nationalId,
    birthDate: toISODate(p.birthDate), lifeStatus: p.lifeStatus,
    deathDate: toISODate(p.deathDate), maritalStatus: p.maritalStatus, phone: p.phone, whatsapp: p.whatsapp,
    residence: p.residence, country: p.country, districtRegion: p.districtRegion, governorate: p.governorate,
    city: p.city, neighborhood: p.neighborhood, kunya: p.kunya, kunyaMode: p.kunyaMode,
    educationLevel: p.educationLevel, universitySpecialization: p.universitySpecialization,
    skills: p.skills, hobbies: p.hobbies, notes: p.notes,
  } as PersonInput;
}

/** يبني بيانات prisma من مدخلات مُتحقَّق منها، مع تطبيع حقول البحث. */
export function toPersonData(input: PersonInput) {
  const nationalId = normalizeNationalId(input.nationalId ?? null);
  const firstName = normalizeNamePart(input.firstName);
  const fatherName = normalizeNamePart(input.fatherName ?? null);
  const grandfatherName = normalizeNamePart(input.grandfatherName ?? null);
  const motherName = normalizeNamePart(input.motherName ?? null);
  const familyName = normalizeNamePart(input.familyName ?? null);
  // الاسم المعروض مشتق من الأجزاء ويُخزَّن للقراءة السريعة.
  const fullName = buildPersonDisplayName({
    firstName,
    fatherName,
    grandfatherName,
    familyName,
  });
  // البحث يشمل كل الأجزاء (مطبّعة) حتى يُطابق أي جزء منها.
  const fullNameSearch = normalizeArabicName(
    [firstName, fatherName, grandfatherName, familyName]
      .filter(Boolean)
      .join(" "),
  );
  return {
    firstName,
    fatherName,
    grandfatherName,
    motherName,
    familyName,
    fullName,
    fullNameSearch,
    fullNameCompactSearch: compactArabicSearch(fullNameSearch),
    gender: input.gender,
    nationalId,
    birthDate: parseDateOnly(input.birthDate ?? null),
    lifeStatus: input.lifeStatus,
    deathDate:
      input.lifeStatus === "DECEASED"
        ? parseDateOnly(input.deathDate ?? null)
        : null,
    phone: input.phone ?? null,
    phoneSearch: normalizePhone(input.phone ?? null),
    whatsapp: input.whatsapp ?? null,
    whatsappSearch: normalizePhone(input.whatsapp ?? null),
    residence: input.residence ?? null,
    country: input.country ?? null,
    districtRegion: input.districtRegion ?? null,
    governorate: input.governorate ?? null,
    city: input.city ?? null,
    neighborhood: input.neighborhood ?? null,
    kunya: input.kunya ?? null,
    kunyaSearch: input.kunya ? normalizeArabicName(input.kunya) : null,
    kunyaMode: input.kunyaMode ?? "AUTO",
    educationLevel: input.educationLevel ?? null,
    universitySpecialization: input.universitySpecialization ?? null,
    skills: input.skills ?? null,
    hobbies: input.hobbies ?? null,
    notes: input.notes ?? null,
  };
}

async function assertNationalIdUnique(
  db: Db,
  nationalId: string | null,
  excludeId?: string,
) {
  if (!nationalId) return;
  const existing = await db.person.findFirst({
    where: { nationalId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (existing) {
    throw new AppError("رقم الهوية مستخدم لشخص آخر", 409);
  }
}

export interface CreatePersonOptions {
  treeParentId?: string | null;
  /** يجعل الشخص جذر فرع مستقل في الشجرة (بلا أب شجري). */
  isBranchRoot?: boolean;
}

export async function createPerson(
  input: PersonInput,
  opts: CreatePersonOptions = {},
  db: Db = prisma,
) {
  const data = toPersonData(input);
  await assertNationalIdUnique(db, data.nationalId);
  return db.person.create({
    data: {
      ...data,
      ...maritalFieldsForCreate(input),
      treeParentId: opts.treeParentId ?? null,
      isBranchRoot: opts.isBranchRoot ?? false,
    },
  });
}

export async function updatePerson(id: string, input: PersonInput, db: Db = prisma) {
  const { recomputeKunyaFor } = await import("./kunya-service");
  const data = toPersonData(input);
  await assertNationalIdUnique(db, data.nationalId, id);
  const existing = await db.person.findUnique({ where: { id } });
  if (!existing) throw new AppError("الشخص غير موجود", 404);
  // الهوية والهاتف القديمان يبقيان كما هما. الصيغة تُفحص فقط إذا تغيّرت القيمة.
  const prevId = normalizeNationalId(existing.nationalId) ?? "";
  const nextId = normalizeNationalId(input.nationalId ?? null) ?? "";
  if (nextId !== prevId) {
    const err = nationalIdProblem(input.nationalId, false);
    if (err) throw new AppError(err, 422);
  }
  const prevPhone = (existing.phone ?? "").trim();
  const nextPhone = (input.phone ?? "").trim();
  if (nextPhone !== prevPhone) {
    const err = phoneProblem(input.phone, false);
    if (err) throw new AppError(err, 422);
  }
  // تغيير الجنس يقلب دور الأب/الأم في روابط أبنائه (أب يصبح أمًّا بلا تحقق): نمنعه
  if (existing.gender !== data.gender) {
    const asParent = await db.parentChild.count({ where: { parentId: id } });
    if (asParent > 0) {
      throw new AppError(
        "لا يمكن تغيير الجنس لشخص مسجّل كأب/أم لأبناء. أزل روابط الأبوّة أولًا.",
        409,
      );
    }
  }
  const result = await db.person.update({
    where: { id },
    data: { ...data, ...maritalFieldsForUpdate(input, existing) },
  });
  // إن كانت الكنية تلقائية أعد حسابها؛ وأعد حساب كنية الوالدين (قد يتغيّر الابن الأكبر)
  if (result.kunyaMode === "AUTO") await recomputeKunyaFor(id, db);
  const parents = await db.parentChild.findMany({
    where: { childId: id },
    select: { parentId: true },
  });
  for (const p of parents) await recomputeKunyaFor(p.parentId, db);
  return result;
}

/** يعثر على مطابقات محتملة (تحذير غير إلزامي) بالاسم المطبّع وتاريخ الميلاد. */
export async function findPossibleDuplicates(
  fullName: string,
  birthDate: string | null | undefined,
  db: Db = prisma,
) {
  const nameSearch = normalizeArabicName(fullName);
  const bd = parseDateOnly(birthDate ?? null);
  return db.person.findMany({
    where: {
      isArchived: false,
      fullNameSearch: nameSearch,
      ...(bd ? { birthDate: bd } : {}),
    },
    select: { id: true, fullName: true, birthDate: true },
    take: 5,
  });
}
