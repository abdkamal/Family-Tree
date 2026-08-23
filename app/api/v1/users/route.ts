import { NextRequest } from "next/server";
import { AppError, handle, ok, requireAdmin } from "@/lib/api";
import { listUsers, createUser } from "@/lib/users";
import { userCreateSchema } from "@/lib/validation";
import { recordAudit } from "@/lib/audit";

export async function GET() {
  return handle(async () => {
    await requireAdmin();
    const users = await listUsers();
    return ok({ users });
  });
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const me = await requireAdmin();
    const body = await req.json();
    const { username, password, role } = userCreateSchema.parse(body);
    if (role === "ADMIN" && me.username !== "admin") {
      throw new AppError("إنشاء حساب مدير متاح لحساب admin فقط", 403);
    }
    const user = await createUser(username, password, role);
    await recordAudit({ actorUserId: me.id, action: "إضافة حساب", entityType: "user", entityId: user.id, entityLabel: user.username, summary: `تم إنشاء حساب بصلاحية ${role === "ADMIN" ? "مدير" : "مشاهد"}` });
    return ok({ user }, { status: 201 });
  });
}
