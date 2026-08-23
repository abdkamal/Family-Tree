import { NextRequest } from "next/server";
import { AppError, handle, ok, requireAdmin } from "@/lib/api";
import { updateUser } from "@/lib/users";
import { userUpdateSchema } from "@/lib/validation";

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
    const user = await updateUser(me.id, id, data);
    return ok({ user });
  });
}
