import { prisma } from "./db";
import { AppError } from "./api";

export interface ArchiveImpact {
  childrenCount: number;
  parentsCount: number;
  spousesCount: number;
  siblingsCount: number;
  visibleTreeChildren: number;
  isRoot: boolean;
}

export async function getArchiveImpact(id: string): Promise<ArchiveImpact> {
  const person = await prisma.person.findUnique({ where: { id } });
  if (!person) throw new AppError("الشخص غير موجود", 404);

  const [childrenCount, parentsCount, spousesCount, siblingsCount, treeChildren, settings] =
    await Promise.all([
      prisma.parentChild.count({ where: { parentId: id } }),
      prisma.parentChild.count({ where: { childId: id } }),
      prisma.spouseRelation.count({
        where: { OR: [{ personAId: id }, { personBId: id }] },
      }),
      prisma.explicitSiblingRelation.count({
        where: { OR: [{ personAId: id }, { personBId: id }] },
      }),
      prisma.person.count({ where: { treeParentId: id, isArchived: false } }),
      prisma.appSettings.findUnique({ where: { id: 1 } }),
    ]);

  return {
    childrenCount,
    parentsCount,
    spousesCount,
    siblingsCount,
    visibleTreeChildren: treeChildren,
    isRoot: settings?.rootPersonId === id,
  };
}

export async function archivePerson(id: string) {
  const impact = await getArchiveImpact(id);
  // منع الأرشفة إذا كانت ستكسر موقع أبناء ظاهرين في الشجرة
  if (impact.visibleTreeChildren > 0) {
    throw new AppError(
      "لا يمكن أرشفة هذا الشخص لأن له أبناء ظاهرين في الشجرة. أعِد تعيين فرعهم أولًا.",
      409,
    );
  }
  return prisma.$transaction(async (tx) => {
    if (impact.isRoot) {
      await tx.appSettings.update({
        where: { id: 1 },
        data: { rootPersonId: null },
      });
    }
    return tx.person.update({
      where: { id },
      data: { isArchived: true, archivedAt: new Date() },
    });
  });
}

export async function restorePerson(id: string) {
  const person = await prisma.person.findUnique({ where: { id } });
  if (!person) throw new AppError("الشخص غير موجود", 404);
  return prisma.person.update({
    where: { id },
    data: { isArchived: false, archivedAt: null },
  });
}

export async function listArchived() {
  return prisma.person.findMany({
    where: { isArchived: true },
    select: { id: true, fullName: true, gender: true, archivedAt: true },
    orderBy: { archivedAt: "desc" },
  });
}
