import { NextRequest } from "next/server";
import { handle, ok, fail, requireUser } from "@/lib/api";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/auth";
import { changeOwnPassword } from "@/lib/users";
import { changePasswordSchema } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const me = await requireUser({ allowMustChange: true });
    const body = await req.json();
    const { currentPassword, newPassword } = changePasswordSchema.parse(body);

    const user = await prisma.user.findUnique({ where: { id: me.id } });
    if (!user) return fail("المستخدم غير موجود", 404);
    const valid = await verifyPassword(user.passwordHash, currentPassword);
    if (!valid) return fail("كلمة المرور الحالية غير صحيحة", 400);

    await changeOwnPassword(me.id, newPassword);
    await recordAudit({ actorUserId: me.id, action: "تغيير كلمة المرور", entityType: "user", entityId: me.id, entityLabel: me.username, summary: "تم تغيير كلمة مرور الحساب" });
    return ok({ ok: true });
  });
}
