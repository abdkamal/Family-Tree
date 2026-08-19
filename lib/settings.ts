import { prisma } from "./db";
import { Prisma } from "@prisma/client";

export async function getSettings() {
  const existing = await prisma.appSettings.findUnique({ where: { id: 1 } });
  if (existing) return existing;
  return prisma.appSettings.create({
    data: {
      id: 1,
      title: process.env.APP_TITLE || "شجرة العائلة",
      timezone: process.env.APP_TIMEZONE || "Asia/Gaza",
    },
  });
}

export async function updateSettings(data: {
  title?: string;
  timezone?: string;
  rootPersonId?: string | null;
  familyName?: string | null;
  baseCountry?: string;
  cardColors?: Prisma.InputJsonValue | null;
}) {
  await getSettings();
  const { cardColors, ...rest } = data;
  return prisma.appSettings.update({
    where: { id: 1 },
    data: {
      ...rest,
      ...(cardColors !== undefined
        ? { cardColors: cardColors === null ? Prisma.DbNull : cardColors }
        : {}),
    },
  });
}

/** يضبط الجذر إذا لم يكن مضبوطًا بعد (يُستخدم عند إنشاء أول شخص). */
export async function ensureRoot(personId: string) {
  const s = await getSettings();
  if (!s.rootPersonId) {
    await prisma.appSettings.update({
      where: { id: 1 },
      data: { rootPersonId: personId },
    });
  }
}
