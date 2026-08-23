import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { hardDeletePerson } from "@/lib/delete";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  confirmName: z.string().optional(),
  newRootId: z.string().uuid().nullable().optional(),
  reparentTo: z.string().uuid().nullable().optional(),
});

// حذف نهائي آمن (منفصل عن الأرشفة عبر DELETE)
export async function POST(req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const opts = bodySchema.parse(body);
    await hardDeletePerson(id, opts);
    await recordAudit({ actorUserId: user.id, action: "حذف نهائي", entityType: "person", entityId: id, summary: "تم حذف شخص نهائيًا" });
    return ok({ id, deleted: true });
  });
}
