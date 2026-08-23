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
    const personIds = logs
      .filter((log) => log.entityType === "person" && log.entityId)
      .map((log) => log.entityId!);
    const people = personIds.length
      ? await prisma.person.findMany({ where: { id: { in: personIds } }, select: { id: true, fullName: true } })
      : [];
    const personNames = new Map(people.map((person) => [person.id, person.fullName]));
    return ok({
      logs: logs.map((log) => ({
        ...log,
        entityLabel: log.entityLabel ?? (log.entityType === "person" ? personNames.get(log.entityId ?? "") ?? null : null),
        actor: log.actorUser?.username ?? "النظام",
        actorUser: undefined,
      })),
    });
  });
}
