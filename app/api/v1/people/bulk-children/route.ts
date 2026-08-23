import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { bulkChildrenSchema } from "@/lib/validation";
import { bulkCreateChildren } from "@/lib/bulk";
import { recordAudit } from "@/lib/audit";

// إضافة عدة أبناء دفعة واحدة (للمدير فقط، معاملة واحدة).
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireAdmin();
    const body = await req.json();
    const input = bulkChildrenSchema.parse(body);
    const result = await bulkCreateChildren(input);
    await recordAudit({ actorUserId: user.id, action: "إضافة أبناء دفعة واحدة", entityType: "person", entityId: input.parentId, summary: `تمت إضافة ${result.ids.length} أبناء دفعة واحدة` });
    return ok({ ids: result.ids, count: result.ids.length }, { status: 201 });
  });
}
