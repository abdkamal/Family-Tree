import { prisma } from "./db";
import { compactArabicSearch, normalizeArabicName, normalizePhone } from "./arabic";
import { formatDateAr } from "./age";
import { matchingEducationLevels } from "./education";
import type { Prisma } from "@prisma/client";

export interface SearchResult {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  birthYear: number | null;
  fatherName: string | null;
}

/**
 * يسبق الاسم المطابق لعبارة البحث الاسمَ الذي يحتويها في وسطه، ثم المطابقة
 * المتساهلة الناتجة من البحث العربي المطبّع. بذلك "حسن احمد" لا يسبقه
 * "خالد حسن احمد" لمجرد أن كليهما يطابقان شرط contains.
 */
export function nameSearchPriority(fullName: string, query: string): number {
  const name = normalizeArabicName(fullName);
  const q = normalizeArabicName(query);
  if (!q) return 4;

  const compactName = compactArabicSearch(fullName);
  const compactQuery = compactArabicSearch(query);
  if (name === q || (compactQuery && compactName === compactQuery)) return 0;
  if (name.startsWith(`${q} `) || (compactQuery && compactName.startsWith(compactQuery))) return 1;
  if (name.includes(q) || (compactQuery && compactName.includes(compactQuery))) return 2;

  const tokens = q.split(" ").filter(Boolean);
  if (tokens.length > 0 && tokens.every((token) => name.includes(token))) return 3;
  return 4;
}

/**
 * بحث موحّد في بيانات الشخص. تبقى الهوية والهاتف مقصورين على المدير.
 */
export async function searchPeople(
  query: string,
  role: "ADMIN" | "VIEWER",
  limit = 20,
  gender?: "MALE" | "FEMALE",
): Promise<SearchResult[]> {
  const q = query.trim();
  if (q.length === 0) return [];

  const nameNorm = normalizeArabicName(q);
  const tokens = nameNorm.split(" ").filter(Boolean);
  const nameConditions = tokens.map((t) => ({
    fullNameSearch: { contains: t },
  }));

  const or: Prisma.PersonWhereInput[] = [];
  if (nameConditions.length) or.push({ AND: nameConditions });
  const compactName = compactArabicSearch(q);
  if (compactName) or.push({ fullNameCompactSearch: { contains: compactName } });
  // البحث بالكنية (مثل: أبو خالد)
  if (nameNorm) or.push({ kunyaSearch: { contains: nameNorm } });

  const text = { contains: q, mode: "insensitive" as const };
  or.push(
    { fullName: text },
    { notes: text },
    { residence: text },
    { country: text },
    { districtRegion: text },
    { governorate: text },
    { city: text },
    { neighborhood: text },
    { universitySpecialization: text },
    { skills: text },
    { hobbies: text },
  );

  const educationLevels = matchingEducationLevels(q);
  if (educationLevels.length) or.push({ educationLevel: { in: educationLevels } });
  if (["حي", "حيّ", "أحياء"].includes(q)) or.push({ lifeStatus: "ALIVE" });
  if (["متوفى", "متوفي", "متوفون", "الأموات"].includes(q)) or.push({ lifeStatus: "DECEASED" });
  if (["ذكر", "رجل", "رجال"].includes(q)) or.push({ gender: "MALE" });
  if (["أنثى", "انثى", "امرأة", "نساء"].includes(q)) or.push({ gender: "FEMALE" });
  if (["أعزب", "عزباء"].includes(q)) or.push({ maritalStatus: "SINGLE" });
  if (["متزوج", "متزوجة"].includes(q)) or.push({ maritalStatus: "MARRIED" });
  if (["مطلق", "مطلقة"].includes(q)) or.push({ maritalStatus: "DIVORCED" });
  if (["أرمل", "أرملة"].includes(q)) or.push({ maritalStatus: "WIDOWED" });

  if (/^\d{4}-\d{2}-\d{2}$/.test(q)) {
    const date = new Date(`${q}T00:00:00.000Z`);
    if (!Number.isNaN(date.getTime())) {
      or.push({ birthDate: date }, { deathDate: date });
    }
  }

  if (role === "ADMIN") {
    or.push({ nationalId: { contains: q } });
    const phone = normalizePhone(q);
    if (phone) or.push(
      { phoneSearch: { contains: phone } },
      { whatsappSearch: { contains: phone } },
    );
  }

  if (or.length === 0) return [];

  const people = await prisma.person.findMany({
    where: { isArchived: false, ...(gender ? { gender } : {}), OR: or },
    select: {
      id: true,
      fullName: true,
      gender: true,
      birthDate: true,
      asChildLinks: {
        where: { parentRole: "FATHER" },
        select: { parent: { select: { fullName: true } } },
        take: 1,
      },
    },
    // نأخذ هامشًا محدودًا قبل ترتيب النتائج في التطبيق، إذ لا يستطيع Prisma
    // ترتيب أولوية التطابق العربي المطبّع مباشرةً.
    orderBy: { fullName: "asc" },
    take: Math.max(limit * 10, 100),
  });

  return people
    .sort((a, b) => {
      const priority = nameSearchPriority(a.fullName, q) - nameSearchPriority(b.fullName, q);
      return priority || a.fullName.localeCompare(b.fullName, "ar");
    })
    .slice(0, limit)
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      gender: p.gender,
      birthYear: p.birthDate ? Number(formatDateAr(p.birthDate)!.slice(-4)) : null,
      fatherName: p.asChildLinks[0]?.parent.fullName ?? null,
    }));
}
