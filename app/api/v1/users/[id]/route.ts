import { NextRequest } from "next/server";
import { AppError, handle, ok, requireAdmin } from "@/lib/api";
import { updateUser } from "@/lib/users";
import { userUpdateSchema } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, { params }: Params) {
  return handle(async () => {
    const me = await requireAdmin();
    const { id } = await params;
    const body = await req.json();
    const data = userUpdateSchema.parse(body);
    if ((data.newPassword || data.role) && me.username !== "admin") {
      throw new AppError("إدارة كلمات المرور والصلاحيات للحسابات الأخرى متاحة لحساب admin فقط", 403);
    }
    const user = await updateUser({ id: me.id, username: me.username }, id, data);
    const action = data.newPassword
      ? "إعادة تعيين كلمة المرور"
      : data.role
        ? "تغيير صلاحية حساب"
        : data.isActive === true
          ? "تفعيل حساب"
          : data.isActive === false
            ? "تعطيل حساب"
            : "تحديث حساب";
    await recordAudit({ actorUserId: me.id, action, entityType: "user", entityId: user.id, entityLabel: user.username, summary: action });
    return ok({ user });
  });
}
