import { NextRequest } from "next/server";
import { handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { createPerson, findPossibleDuplicates } from "@/lib/people";
import { ensureRoot } from "@/lib/settings";
import { prisma } from "@/lib/db";
import { personCreateSchema } from "@/lib/validation";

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
      const take = Math.min(Math.max(Number(searchParams.get("take") ?? 100), 1), 500);
      const people = await prisma.person.findMany({
        where: { isArchived: false, ...(q ? { fullName: { contains: q, mode: "insensitive" } } : {}) },
        orderBy: { fullName: "asc" }, take,
        select: { id: true, fullName: true, firstName: true, fatherName: true, grandfatherName: true, familyName: true, kunya: true, gender: true, nationalId: true, birthDate: true, lifeStatus: true, deathDate: true, phone: true, country: true, districtRegion: true, governorate: true, city: true, neighborhood: true },
      });
      return ok({ people });
    }
    return ok({ duplicates: [] });
  });
}

// POST: إنشاء شخص جديد (أول شخص يصبح الجذر تلقائيًا)
export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const body = await req.json();
    const input = personCreateSchema.parse(body);

    const count = await prisma.person.count();
    // الإنشاء المستقل (الجد الأكبر أو فرع مستقل) = جذر فرع
    const person = await createPerson(input, { isBranchRoot: true });
    if (count === 0) {
      await ensureRoot(person.id);
    }
    return ok({ id: person.id }, { status: 201 });
  });
}
