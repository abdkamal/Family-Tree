import { NextRequest } from "next/server";
import { handle, ok, requireAdmin } from "@/lib/api";
import { bulkChildrenSchema } from "@/lib/validation";
import { bulkCreateChildren } from "@/lib/bulk";

// إضافة عدة أبناء دفعة واحدة (للمدير فقط، معاملة واحدة).
export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireAdmin();
    const body = await req.json();
    const input = bulkChildrenSchema.parse(body);
    const result = await bulkCreateChildren(input);
    return ok({ ids: result.ids, count: result.ids.length }, { status: 201 });
  });
}
