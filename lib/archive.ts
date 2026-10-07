import { prisma } from "./db";
import { AppError } from "./api";
import { detachToBranchRoot, isReachableInTree } from "./tree-attach";
import { recomputeKunyaFor } from "./kunya-service";
import type { Db } from "./people";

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
  return prisma.$transaction(async (tx) => {
    const person = await tx.person.findUnique({ where: { id } });
    if (!person) throw new AppError("الشخص غير موجود", 404);
    // منع الأرشفة إذا كانت ستكسر موقع أبناء ظاهرين في الشجرة (داخل المعاملة)
    const visibleTreeChildren = await tx.person.count({
      where: { treeParentId: id, isArchived: false },
    });
    if (visibleTreeChildren > 0) {
      throw new AppError(
        "لا يمكن أرشفة هذا الشخص لأن له أبناء ظاهرين في الشجرة. أعِد تعيين فرعهم أولًا.",
        409,
      );
    }
    const settings = await tx.appSettings.findUnique({ where: { id: 1 } });
    if (settings?.rootPersonId === id) {
      await tx.appSettings.update({
        where: { id: 1 },
        data: { rootPersonId: null },
      });
    }
    const archived = await tx.person.update({
      where: { id },
      data: { isArchived: true, archivedAt: new Date() },
    });
    // المؤرشف لا يُحتسب ابنًا في كنية والديه
    await recomputeParentsKunya(tx, id);
    return archived;
  });
}

async function recomputeParentsKunya(tx: Db, childId: string) {
  const parents = await tx.parentChild.findMany({
    where: { childId },
    select: { parentId: true },
  });
  for (const p of parents) await recomputeKunyaFor(p.parentId, tx);
}

export async function restorePerson(id: string) {
  return prisma.$transaction(async (tx) => {
    const person = await tx.person.findUnique({ where: { id } });
    if (!person) throw new AppError("الشخص غير موجود", 404);
    const restored = await tx.person.update({
      where: { id },
      data: { isArchived: false, archivedAt: null },
    });
    // كان تحت أب مؤرشف/غير مرئي: يصبح جذر فرع حتى لا يبقى مخفيًا مع ذريته
    if (
      person.treeParentId &&
      !person.isBranchRoot &&
      !(await isReachableInTree(tx, id))
    ) {
      await detachToBranchRoot(tx, id);
    }
    await recomputeParentsKunya(tx, id);
    return restored;
  });
}

export async function listArchived() {
  return prisma.person.findMany({
    where: { isArchived: true },
    select: { id: true, fullName: true, gender: true, archivedAt: true },
    orderBy: { archivedAt: "desc" },
  });
}
