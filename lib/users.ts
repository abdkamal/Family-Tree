import { prisma } from "./db";
import { AppError } from "./api";
import { hashPassword, destroyAllSessionsForUser, createSession } from "./auth";

export async function listUsers() {
  return prisma.user.findMany({
    select: {
      id: true,
      username: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function createUser(
  username: string,
  password: string,
  role: "ADMIN" | "VIEWER",
) {
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) throw new AppError("اسم المستخدم مستخدم بالفعل", 409);
  const passwordHash = await hashPassword(password);
  return prisma.user.create({
    data: { username, passwordHash, role },
    select: { id: true, username: true, role: true },
  });
}

/** حساب "admin" هو المدير الأعلى. */
export const SUPER_ADMIN = "admin";

/**
 * حماية الحسابات الإدارية: لا يعدّل حساب "admin" ولا مديرًا آخر إلا حساب "admin".
 * (المدير العادي يعدّل نفسه فقط عبر مسارات الحساب الشخصي، وحدود نفسه تُفحص أدناه.)
 */
export function assertCanModifyUser(
  actor: { id: string; username: string },
  target: { id: string; username: string; role: "ADMIN" | "VIEWER" },
) {
  if (actor.username === SUPER_ADMIN) return;
  if (target.username === SUPER_ADMIN) {
    throw new AppError("حساب admin محمي ولا يمكن تعديله من حساب آخر", 403);
  }
  if (target.role === "ADMIN" && target.id !== actor.id) {
    throw new AppError("لا يمكن تعديل حساب مدير آخر", 403);
  }
}

export async function updateUser(
  actor: { id: string; username: string },
  targetId: string,
  data: { role?: "ADMIN" | "VIEWER"; isActive?: boolean; newPassword?: string },
) {
  const actingUserId = actor.id;
  const target = await prisma.user.findUnique({ where: { id: targetId } });
  if (!target) throw new AppError("المستخدم غير موجود", 404);
  assertCanModifyUser(actor, target);

  // منع المدير من تعطيل أو إنزال رتبة نفسه (تجنّب القفل الذاتي)
  if (actingUserId === targetId) {
    if (data.isActive === false) throw new AppError("لا يمكنك تعطيل حسابك", 400);
    if (data.role && data.role !== "ADMIN")
      throw new AppError("لا يمكنك إنزال رتبة حسابك", 400);
  }

  const update: Record<string, unknown> = {};
  if (data.role) update.role = data.role;
  if (data.isActive !== undefined) update.isActive = data.isActive;
  if (data.newPassword) {
    update.passwordHash = await hashPassword(data.newPassword);
    update.mustChangePassword = true;
    update.failedAttempts = 0;
    update.lockedUntil = null;
  }

  // فحص "آخر مدير نشط" والتحديث في معاملة واحدة مسلسلة (يمنع سباق تعطيل مديرين معًا)
  const result = await prisma.$transaction(
    async (tx) => {
      if (data.isActive === false || data.role === "VIEWER") {
        if (target.role === "ADMIN") {
          const activeAdmins = await tx.user.count({
            where: { role: "ADMIN", isActive: true },
          });
          if (activeAdmins <= 1)
            throw new AppError("لا يمكن تعطيل/إنزال آخر مدير نشط", 400);
        }
      }
      return tx.user.update({
        where: { id: targetId },
        data: update,
        select: { id: true, username: true, role: true, isActive: true },
      });
    },
    { isolationLevel: "Serializable" },
  );

  // عند تعطيل المستخدم أو تغيير كلمته، أبطل جلساته
  if (data.isActive === false || data.newPassword) {
    await destroyAllSessionsForUser(targetId);
  }
  return result;
}

/**
 * يغيّر كلمة مرور المستخدم، يبطل كل جلساته (بما فيها جلسات سرقها مهاجم)،
 * ويصفّر عدّاد القفل، ثم يُصدر جلسة جديدة لهذا الجهاز ويعيد رمزها.
 */
export async function changeOwnPassword(
  userId: string,
  newPassword: string,
): Promise<string> {
  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePassword: false, failedAttempts: 0, lockedUntil: null },
  });
  await destroyAllSessionsForUser(userId);
  return createSession(userId);
}
