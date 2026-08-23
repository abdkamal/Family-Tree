import { NextRequest } from "next/server";
import { handle, ok, requireAdmin, requireUser } from "@/lib/api";
import { getPersonDetails } from "@/lib/person-details";
import { updatePerson } from "@/lib/people";
import { archivePerson } from "@/lib/archive";
import { personUpdateSchema } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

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
    const body = await req.json();
    const input = personUpdateSchema.parse(body);
    await updatePerson(id, input);
    await recordAudit({ actorUserId: user.id, action: "تعديل شخص", entityType: "person", entityId: id, summary: "تم تعديل بيانات شخص" });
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
