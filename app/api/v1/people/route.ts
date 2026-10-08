import { NextRequest } from "next/server";
import { handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { createPerson, findPossibleDuplicates } from "@/lib/people";
import { ensureRoot, getAppToday } from "@/lib/settings";
import { prisma } from "@/lib/db";
import { personCreateSchema } from "@/lib/validation";
import type { Prisma } from "@prisma/client";
import { matchingEducationLevels } from "@/lib/education";
import { compactArabicSearch } from "@/lib/arabic";
import { computeAge } from "@/lib/age";
import { recordAudit } from "@/lib/audit";

// GET: فحص التكرارات المحتملة (للمدير) — name & birthDate اختياريان
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireUser();
    const { searchParams } = new URL(req.url);
    const name = searchParams.get("name");
    if (name) {
      const dups = await findPossibleDuplicates(
        name,
        searchParams.get("birthDate"),
      );
      return ok({ duplicates: dups });
    }
    if (searchParams.get("grid") === "1") {
      await requireAdmin();
      const q = (searchParams.get("q") ?? "").trim();
      const take = Math.min(Math.max(Number(searchParams.get("take") ?? 25), 1), 100);
      const page = Math.max(Number(searchParams.get("page") ?? 1), 1);
      const sortKeys = ["fullName","firstName","fatherName","grandfatherName","familyName","birthDate","age","gender","lifeStatus","country","governorate","city","educationLevel","universitySpecialization"] as const;
      const requested = searchParams.get("sort") ?? "fullName";
      const requestedSort = sortKeys.includes(requested as typeof sortKeys[number]) ? requested as typeof sortKeys[number] : "fullName";
      const sort = requestedSort === "age" ? "birthDate" : requestedSort;
      const dir = searchParams.get("dir") === "desc" ? "desc" : "asc";
      const gender = searchParams.get("gender"); const lifeStatus = searchParams.get("lifeStatus");
      const text = { contains: q, mode: "insensitive" as const };
      const educationLevels = matchingEducationLevels(q);
      const compactName = compactArabicSearch(q);
      const where: Prisma.PersonWhereInput = { isArchived: false, ...(q ? { OR: [{ fullName: text },...(compactName ? [{ fullNameCompactSearch: { contains: compactName } }] : []),{ firstName: text },{ fatherName: text },{ grandfatherName: text },{ motherName: text },{ familyName: text },{ kunya: text },{ nationalId: text },{ phone: text },{ whatsapp: text },{ residence: text },{ country: text },{ districtRegion: text },{ governorate: text },{ city: text },{ neighborhood: text },{ universitySpecialization: text },{ skills: text },{ hobbies: text },{ notes: text },...(educationLevels.length ? [{ educationLevel: { in: educationLevels } }] : [])] } : {}), ...(gender === "MALE" || gender === "FEMALE" ? { gender } : {}), ...(lifeStatus === "ALIVE" || lifeStatus === "DECEASED" ? { lifeStatus } : {}) };
      const [total, people] = await prisma.$transaction([
        prisma.person.count({ where }),
        prisma.person.findMany({ where, orderBy: { [sort]: dir }, skip: (page - 1) * take, take, select: { id: true, fullName: true, kunyaMode: true, firstName: true, fatherName: true, grandfatherName: true, motherName: true, familyName: true, kunya: true, gender: true, nationalId: true, birthDate: true, lifeStatus: true, maritalStatus: true, deathDate: true, phone: true, whatsapp: true, residence: true, country: true, districtRegion: true, governorate: true, city: true, neighborhood: true, educationLevel: true, universitySpecialization: true, skills: true, hobbies: true, notes: true, asChildLinks: { select: { parentRole: true, parent: { select: { id: true, fullName: true } } } } } }),
      ]);
      const today = await getAppToday();
      return ok({ people: people.map(p => {
        const age = computeAge({ birthDate: p.birthDate, lifeStatus: p.lifeStatus, deathDate: p.deathDate, now: today });
        return { ...p, age: age.years, ageLabel: age.label, fatherRel: p.asChildLinks.find(x => x.parentRole === "FATHER")?.parent ?? null, motherRel: p.asChildLinks.find(x => x.parentRole === "MOTHER")?.parent ?? null, asChildLinks: undefined };
      }), total, pages: Math.max(1, Math.ceil(total / take)) });
    }
    return ok({ duplicates: [] });
  });
}

// POST: إنشاء شخص جديد (أول شخص يصبح الجذر تلقائيًا)
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = await req.json();
    const input = personCreateSchema.parse(body);

    const count = await prisma.person.count();
    // الإنشاء المستقل (الجد الأكبر أو فرع مستقل) = جذر فرع
    const person = await createPerson(input, { isBranchRoot: true });
    if (count === 0) {
      await ensureRoot(person.id);
    }
    await recordAudit({ actorUserId: user.id, action: "إضافة شخص", entityType: "person", entityId: person.id, entityLabel: person.fullName, summary: "تمت إضافة شخص جديد" });
    return ok({ id: person.id }, { status: 201 });
  });
}
