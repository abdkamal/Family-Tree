import { prisma } from "./db";
import { Prisma } from "@prisma/client";
import { AppError } from "./api";
import { ensureReachable } from "./tree-attach";
import { todayInTimezone } from "./age";
import type { Db } from "./people";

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

/**
 * اسم العائلة للنموذج العام: من الإعدادات، وإن كان فارغًا فأكثر اسم عائلة تكرارًا
 * بين الأشخاص غير المؤرشفين (أغلب النسخ لم تضبط الإعداد).
 */
export async function effectiveFamilyName(configured: string | null | undefined): Promise<string | null> {
  const set = configured?.trim();
  if (set) return set;
  const top = await prisma.person.groupBy({
    by: ["familyName"],
    where: { isArchived: false, familyName: { not: null } },
    _count: { _all: true },
    orderBy: { _count: { familyName: "desc" } },
    take: 1,
  });
  return top[0]?.familyName?.trim() || null;
}

/** تاريخ اليوم (Date-only) بتوقيت إعدادات التطبيق لا بتوقيت UTC. */
export async function getAppToday(): Promise<Date> {
  const s = await getSettings();
  return todayInTimezone(s.timezone);
}

/**
 * يغيّر الجذر الأساسي داخل معاملة: الجذر الجديد يجب أن يكون موجودًا وغير مؤرشف
 * ويصبح جذر فرع، والجذر القديم يبقى مرئيًا (جذر فرع إن لم يكن مرئيًا بغيره).
 */
export async function setRootPerson(db: Db, newRootId: string | null) {
  const current = await db.appSettings.findUnique({ where: { id: 1 } });
  const oldRootId = current?.rootPersonId ?? null;
  if (newRootId) {
    const nr = await db.person.findUnique({
      where: { id: newRootId },
      select: { isArchived: true },
    });
    if (!nr || nr.isArchived) throw new AppError("الجذر الجديد غير صالح", 400);
    // جذر فرع بلا أب شجري: بقاء treeParentId يجعله جذرًا وابنًا معًا (يظهر مرتين في قائمة الفروع).
    // رابط النسب ParentChild لا يتغيّر فلا تضيع معلومة الأبوّة، ويمكن إعادة الربط لاحقًا.
    await db.person.update({
      where: { id: newRootId },
      data: { isBranchRoot: true, treeParentId: null },
    });
  }
  // الإعداد أولًا: ensureReachable يعدّ الجذر الحالي مرئيًا، فلو بقي القديم جذرًا لما رُقّي
  await db.appSettings.update({
    where: { id: 1 },
    data: { rootPersonId: newRootId },
  });
  if (oldRootId && oldRootId !== newRootId) {
    const old = await db.person.findUnique({
      where: { id: oldRootId },
      select: { isArchived: true },
    });
    if (old && !old.isArchived) await ensureReachable(db, oldRootId);
  }
}

export async function updateSettings(data: {
  title?: string;
  timezone?: string;
  rootPersonId?: string | null;
  familyName?: string | null;
  baseCountry?: string;
  cardColors?: Prisma.InputJsonValue | null;
  publicFormEnabled?: boolean;
  publicFormMessage?: string | null;
}) {
  await getSettings();
  const { cardColors, rootPersonId, ...rest } = data;
  return prisma.$transaction(async (tx) => {
    if (rootPersonId !== undefined) await setRootPerson(tx, rootPersonId);
    return tx.appSettings.update({
      where: { id: 1 },
      data: {
        ...rest,
        ...(cardColors !== undefined
          ? { cardColors: cardColors === null ? Prisma.DbNull : cardColors }
          : {}),
      },
    });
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
