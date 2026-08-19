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
