import { NextRequest } from "next/server";
import { AppError, handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { getPersonDetails } from "@/lib/person-details";
import { updatePerson, personToInput } from "@/lib/people";
import { archivePerson } from "@/lib/archive";
import { personUpdateSchema } from "@/lib/validation";
import { personAuditChanges, recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireUser();
    const { id } = await params;
    const details = await getPersonDetails(id, user.role);
    return ok(details);
  });
}

export async function PATCH(req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const raw = await req.json();
    const before = await prisma.person.findUnique({ where: { id } });
    // تعديل جزئي (شبكة البيانات): تُدمج الحقول المرسلة فوق البيانات الحالية بدل استبدالها كلها
    let body = raw;
    if (raw && raw.partial === true) {
      if (!before) throw new AppError("الشخص غير موجود", 404);
      const patch = { ...raw };
      delete patch.partial;
      body = { ...personToInput(before), ...patch };
    }
    const input = personUpdateSchema.parse(body);
    const updated = await updatePerson(id, input);
    const changes = before ? personAuditChanges(before, updated) : [];
    await recordAudit({ actorUserId: user.id, action: "تعديل شخص", entityType: "person", entityId: id, entityLabel: updated.fullName, summary: changes.length ? `تم تعديل ${changes.length} حقل` : "تم حفظ بيانات الشخص دون تغيير ظاهر", metadata: { changes } });
    return ok({ id });
  });
}

// DELETE = أرشفة آمنة (ليس حذفًا نهائيًا)
export async function DELETE(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    await archivePerson(id);
    await recordAudit({ actorUserId: user.id, action: "أرشفة شخص", entityType: "person", entityId: id, summary: "تمت أرشفة شخص" });
    return ok({ id, archived: true });
  });
}
