import { AppError, handle, ok, requireAdmin } from "@/lib/api";
import { prisma } from "@/lib/db";

export async function GET() {
  return handle(async () => {
    const user = await requireAdmin();
    if (user.username !== "admin") {
      throw new AppError("سجل التدقيق متاح لحساب admin فقط", 403);
    }
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { actorUser: { select: { username: true } } },
    });
    return ok({
      logs: logs.map((log) => ({
        ...log,
        actor: log.actorUser?.username ?? "النظام",
        actorUser: undefined,
      })),
    });
  });
}
