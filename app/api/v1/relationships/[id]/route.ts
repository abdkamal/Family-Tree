import { NextRequest } from "next/server";
import { handle, ok, fail, requireAdmin } from "@/lib/api";
import { removeRelationship, type RelationshipKind } from "@/lib/relations";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const kind = new URL(req.url).searchParams.get("kind") as RelationshipKind;
    if (!["parentchild", "spouse", "sibling"].includes(kind)) {
      return fail("نوع العلاقة غير صالح", 400);
    }
    await removeRelationship(kind, id);
    await recordAudit({ actorUserId: user.id, action: "حذف علاقة", entityType: "relationship", entityId: id, summary: `تم حذف علاقة من نوع ${kind}` });
    return ok({ ok: true });
  });
}
