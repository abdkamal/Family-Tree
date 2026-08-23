import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { restorePerson } from "@/lib/archive";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    await restorePerson(id);
    await recordAudit({ actorUserId: user.id, action: "استعادة شخص", entityType: "person", entityId: id, summary: "تمت استعادة شخص من الأرشيف" });
    return ok({ id, restored: true });
  });
}
