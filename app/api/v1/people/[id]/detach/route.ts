import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { detachBranch } from "@/lib/relations";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

// فك الشخص ليصبح جذر فرع مستقل (بلا أب شجري) دون حذف ذريته.
export async function POST(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const person = await detachBranch(id);
    await recordAudit({ actorUserId: user.id, action: "فك فرع", entityType: "person", entityId: id, entityLabel: person.fullName, summary: "تم فك الشخص ليصبح فرعًا مستقلًا" });
    return ok({ id, detached: true });
  });
}
