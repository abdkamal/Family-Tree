import { NextRequest } from "next/server";
import { handle, ok, fail, requireAdmin } from "@/lib/api";
import { removeRelationship, type RelationshipKind } from "@/lib/relations";

type Params = { params: Promise<{ id: string }> };

export async function DELETE(req: NextRequest, { params }: Params) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    const kind = new URL(req.url).searchParams.get("kind") as RelationshipKind;
    if (!["parentchild", "spouse", "sibling"].includes(kind)) {
      return fail("نوع العلاقة غير صالح", 400);
    }
    await removeRelationship(kind, id);
    return ok({ ok: true });
  });
}
