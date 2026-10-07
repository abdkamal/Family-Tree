import { NextRequest } from "next/server";
import { z } from "zod";
import { handle, ok, requireAdmin } from "@/lib/api";
import { AppError } from "@/lib/api";
import { addParent } from "@/lib/relations";
import { isReachableInTree } from "@/lib/tree-attach";
import { prisma } from "@/lib/db";
import { recordAudit } from "@/lib/audit";

const schema = z.object({ parentId: z.string().uuid(), role: z.enum(["FATHER", "MOTHER"]), replace: z.boolean().optional(), setAsTreeParent: z.boolean().optional() });
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const input = schema.parse(await req.json());
    const parent = await prisma.person.findUnique({ where: { id: input.parentId }, select: { gender: true } });
    if (!parent) throw new AppError("الشخص غير موجود", 404);
    if ((input.role === "FATHER" && parent.gender !== "MALE") || (input.role === "MOTHER" && parent.gender !== "FEMALE")) {
      throw new AppError(input.role === "FATHER" ? "يجب اختيار شخص مسجل كذكر للأب" : "يجب اختيار شخص مسجل كأنثى للأم", 422);
    }
    // موقع الشجرة يتبع الأب فقط؛ الأم لا تنقل الشخص إلا إن كان غير مرئي أصلًا
    const setAsTreeParent = input.role === "FATHER"
      ? input.setAsTreeParent ?? true
      : !(await isReachableInTree(prisma, id));
    await addParent(id, input.parentId, { replace: input.replace ?? true, setAsTreeParent });
    await recordAudit({ actorUserId: user.id, action: "تعديل والد", entityType: "relationship", entityId: id, summary: `تم تعيين ${input.role === "FATHER" ? "الأب" : "الأم"}` });
    return ok({ id });
  });
}
