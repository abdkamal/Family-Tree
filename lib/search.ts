import { prisma } from "./db";
import { normalizeArabicName, normalizePhone } from "./arabic";
import { formatDateAr } from "./age";

export interface SearchResult {
  id: string;
  fullName: string;
  birthYear: number | null;
  fatherName: string | null;
}

/**
 * بحث ودّي للأسماء العربية. المشاهد يبحث بالاسم فقط.
 * المدير يبحث أيضًا برقم الهوية والهاتف.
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

  const or: object[] = [];
  if (nameConditions.length) or.push({ AND: nameConditions });
  // البحث بالكنية (مثل: أبو خالد)
  if (nameNorm) or.push({ kunyaSearch: { contains: nameNorm } });

  if (role === "ADMIN") {
    or.push({ nationalId: { contains: q } });
    const phone = normalizePhone(q);
    if (phone) or.push({ phoneSearch: { contains: phone } });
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
