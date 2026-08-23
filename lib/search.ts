import { prisma } from "./db";
import { compactArabicSearch, normalizeArabicName, normalizePhone } from "./arabic";
import { formatDateAr } from "./age";
import { matchingEducationLevels } from "./education";
import type { Prisma } from "@prisma/client";

export interface SearchResult {
  id: string;
  fullName: string;
  birthYear: number | null;
  fatherName: string | null;
}

/**
 * بحث موحّد في بيانات الشخص. تبقى الهوية والهاتف مقصورين على المدير.
 */
export async function searchPeople(
  query: string,
  role: "ADMIN" | "VIEWER",
  limit = 20,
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
    where: { isArchived: false, OR: or },
    select: {
      id: true,
      fullName: true,
      birthDate: true,
      asChildLinks: {
        where: { parentRole: "FATHER" },
        select: { parent: { select: { fullName: true } } },
        take: 1,
      },
    },
    take: limit,
  });

  return people.map((p) => ({
    id: p.id,
    fullName: p.fullName,
    birthYear: p.birthDate ? Number(formatDateAr(p.birthDate)!.slice(-4)) : null,
    fatherName: p.asChildLinks[0]?.parent.fullName ?? null,
  }));
}
