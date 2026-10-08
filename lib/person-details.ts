import { prisma } from "./db";
import { AppError } from "./api";
import { getAppToday } from "./settings";
import { computeAge, formatDateAr, toISODate } from "./age";
import type { Gender } from "./labels";
import type { EducationLevelValue } from "./education";
import type { MaritalStatus } from "@prisma/client";
import { householdSizesFor, type HouseholdSize } from "./household";

export interface PersonRef {
  id: string;
  fullName: string;
  gender: Gender;
  ageLabel: string;
}

export interface PersonDetails {
  id: string;
  fullName: string;
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  motherName: string | null;
  familyName: string | null;
  legacyFullName: string | null;
  gender: Gender;
  lifeStatus: "ALIVE" | "DECEASED";
  maritalStatus: MaritalStatus | null;
  household: HouseholdSize;
  birthDate: string | null;
  deathDate: string | null;
  birthDateISO: string | null;
  deathDateISO: string | null;
  ageLabel: string;
  residence: string | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  kunya: string | null;
  kunyaMode: "AUTO" | "MANUAL";
  educationLevel: EducationLevelValue | null;
  universitySpecialization: string | null;
  skills: string | null;
  hobbies: string | null;
  notes: string | null;
  photoId: string | null;
  isArchived: boolean;
  isBranchRoot: boolean;
  treeParentId: string | null;
  // حقول حساسة — null للمشاهد
  nationalId: string | null;
  phone: string | null;
  whatsapp: string | null;
  // العلاقات
  father: PersonRef | null;
  mother: PersonRef | null;
  spouses: PersonRef[];
  children: PersonRef[];
  childrenCount: number;
  brothers: PersonRef[];
  sisters: PersonRef[];
}

function toRefAt(p: {
  id: string;
  fullName: string;
  gender: Gender;
  birthDate: Date | null;
  lifeStatus: "ALIVE" | "DECEASED";
  deathDate: Date | null;
}, now: Date): PersonRef {
  return {
    id: p.id,
    fullName: p.fullName,
    gender: p.gender,
    ageLabel: computeAge({
      birthDate: p.birthDate,
      lifeStatus: p.lifeStatus,
      deathDate: p.deathDate,
      now,
    }).label,
  };
}

const refSelect = {
  id: true,
  fullName: true,
  gender: true,
  birthDate: true,
  lifeStatus: true,
  deathDate: true,
  isArchived: true,
} as const;

export async function getPersonDetails(
  id: string,
  role: "ADMIN" | "VIEWER",
): Promise<PersonDetails> {
  const p = await prisma.person.findUnique({ where: { id } });
  if (!p) throw new AppError("الشخص غير موجود", 404);
  // المؤرشفون للمدير فقط
  if (p.isArchived && role !== "ADMIN") throw new AppError("الشخص غير موجود", 404);
  // "اليوم" بتوقيت إعدادات التطبيق (لا UTC) لحساب الأعمار
  const now = await getAppToday();
  const toRef = (r: Parameters<typeof toRefAt>[0]) => toRefAt(r, now);

  // الآباء
  const parentLinks = await prisma.parentChild.findMany({
    where: { childId: id },
    include: { parent: { select: refSelect } },
  });
  let father: PersonRef | null = null;
  let mother: PersonRef | null = null;
  const myParentIds: string[] = [];
  for (const link of parentLinks) {
    myParentIds.push(link.parentId);
    if (link.parent.isArchived) continue;
    if (link.parentRole === "FATHER") father = toRef(link.parent);
    else mother = toRef(link.parent);
  }

  // الأزواج
  const spouseLinks = await prisma.spouseRelation.findMany({
    where: { OR: [{ personAId: id }, { personBId: id }] },
    include: {
      personA: { select: refSelect },
      personB: { select: refSelect },
    },
  });
  const spouses = spouseLinks
    .map((l) => (l.personAId === id ? l.personB : l.personA))
    .filter((x) => !x.isArchived)
    .map(toRef);

  // الأبناء
  const childLinks = await prisma.parentChild.findMany({
    where: { parentId: id },
    include: { child: { select: refSelect } },
  });
  const children = childLinks
    .map((l) => l.child)
    .filter((c) => !c.isArchived)
    .map(toRef);

  // الإخوة: مستنتَجون من الآباء المشتركين + الصريحون، مع إزالة التكرار
  const siblingIds = new Set<string>();
  if (myParentIds.length) {
    const shared = await prisma.parentChild.findMany({
      where: { parentId: { in: myParentIds }, childId: { not: id } },
      select: { childId: true },
    });
    for (const s of shared) siblingIds.add(s.childId);
  }
  const explicit = await prisma.explicitSiblingRelation.findMany({
    where: { OR: [{ personAId: id }, { personBId: id }] },
    select: { personAId: true, personBId: true },
  });
  for (const e of explicit) {
    siblingIds.add(e.personAId === id ? e.personBId : e.personAId);
  }
  const siblings = siblingIds.size
    ? await prisma.person.findMany({
        where: { id: { in: [...siblingIds] }, isArchived: false },
        select: refSelect,
      })
    : [];
  const brothers = siblings.filter((s) => s.gender === "MALE").map(toRef);
  const sisters = siblings.filter((s) => s.gender === "FEMALE").map(toRef);

  const household = (await householdSizesFor(prisma, [id])).get(id) ?? { total: 0, self: 0, spouses: 0, children: 0 };
  const age = computeAge({
    birthDate: p.birthDate,
    lifeStatus: p.lifeStatus,
    deathDate: p.deathDate,
    now,
  });

  const isAdmin = role === "ADMIN";

  return {
    id: p.id,
    fullName: p.fullName,
    firstName: p.firstName,
    fatherName: p.fatherName,
    grandfatherName: p.grandfatherName,
    motherName: p.motherName,
    familyName: p.familyName,
    legacyFullName: p.legacyFullName,
    gender: p.gender,
    lifeStatus: p.lifeStatus,
    maritalStatus: p.maritalStatus,
    household,
    birthDate: formatDateAr(p.birthDate),
    deathDate: formatDateAr(p.deathDate),
    birthDateISO: isAdmin ? toISODate(p.birthDate) : null,
    deathDateISO: isAdmin ? toISODate(p.deathDate) : null,
    ageLabel: age.label,
    residence: p.residence,
    country: p.country,
    districtRegion: p.districtRegion,
    governorate: p.governorate,
    city: p.city,
    neighborhood: p.neighborhood,
    kunya: p.kunya,
    kunyaMode: p.kunyaMode,
    educationLevel: p.educationLevel,
    universitySpecialization: p.universitySpecialization,
    skills: p.skills,
    hobbies: p.hobbies,
    notes: p.notes,
    photoId: p.photoId,
    isArchived: p.isArchived,
    isBranchRoot: p.isBranchRoot,
    treeParentId: p.treeParentId,
    nationalId: isAdmin ? p.nationalId : null,
    phone: isAdmin ? p.phone : null,
    whatsapp: isAdmin ? p.whatsapp : null,
    father,
    mother,
    spouses,
    children,
    childrenCount: children.length,
    brothers,
    sisters,
  };
}
