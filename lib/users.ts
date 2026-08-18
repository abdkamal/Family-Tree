import { prisma } from "./db";
import { AppError } from "./api";
import { hashPassword, destroyAllSessionsForUser } from "./auth";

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

export async function updateUser(
  actingUserId: string,
  targetId: string,
  data: { role?: "ADMIN" | "VIEWER"; isActive?: boolean; newPassword?: string },
) {
  const target = await prisma.user.findUnique({ where: { id: targetId } });
  if (!target) throw new AppError("المستخدم غير موجود", 404);

  // منع المدير من تعطيل أو إنزال رتبة نفسه (تجنّب القفل الذاتي)
  if (actingUserId === targetId) {
    if (data.isActive === false) throw new AppError("لا يمكنك تعطيل حسابك", 400);
    if (data.role && data.role !== "ADMIN")
      throw new AppError("لا يمكنك إنزال رتبة حسابك", 400);
  }

  // لا تُعطّل آخر مدير نشط
  if (data.isActive === false || data.role === "VIEWER") {
    if (target.role === "ADMIN") {
      const activeAdmins = await prisma.user.count({
        where: { role: "ADMIN", isActive: true },
      });
      if (activeAdmins <= 1)
        throw new AppError("لا يمكن تعطيل/إنزال آخر مدير نشط", 400);
    }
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

  const result = await prisma.user.update({
    where: { id: targetId },
    data: update,
    select: { id: true, username: true, role: true, isActive: true },
  });

  // عند تعطيل المستخدم أو تغيير كلمته، أبطل جلساته
  if (data.isActive === false || data.newPassword) {
    await destroyAllSessionsForUser(targetId);
  }
  return result;
}

export async function changeOwnPassword(
  userId: string,
  newPassword: string,
) {
  const passwordHash = await hashPassword(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePassword: false },
  });
}
