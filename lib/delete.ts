import { prisma } from "./db";
import { AppError } from "./api";
import { recordAudit } from "./audit";
import { deletePhoto } from "./photos";
import { setRootPerson } from "./settings";
import { recomputeKunyaFor } from "./kunya-service";
import { ensureReachable, isReachableInTree, treeChainReaches } from "./tree-attach";

export interface DeleteImpact {
  id: string;
  fullName: string;
  childrenCount: number;
  parentsCount: number;
  spousesCount: number;
  siblingsCount: number;
  /** الأبناء الذين يظهرون تحت هذا الشخص في الشجرة (tree_parent). */
  treeChildren: { id: string; fullName: string }[];
  isRoot: boolean;
  isLastPerson: boolean;
  /** أب بديل مشترك مقترح للأبناء (إن وُجد واحد واضح). */
  suggestedTreeParentId: string | null;
  suggestedTreeParentName: string | null;
}

export async function getDeleteImpact(id: string): Promise<DeleteImpact> {
  const person = await prisma.person.findUnique({ where: { id } });
  if (!person) throw new AppError("الشخص غير موجود", 404);

  const [childrenCount, parentsCount, spousesCount, siblingsCount, treeChildren, settings, total] =
    await Promise.all([
      prisma.parentChild.count({ where: { parentId: id } }),
      prisma.parentChild.count({ where: { childId: id } }),
      prisma.spouseRelation.count({
        where: { OR: [{ personAId: id }, { personBId: id }] },
      }),
      prisma.explicitSiblingRelation.count({
        where: { OR: [{ personAId: id }, { personBId: id }] },
      }),
      prisma.person.findMany({
        where: { treeParentId: id },
        select: { id: true, fullName: true },
      }),
      prisma.appSettings.findUnique({ where: { id: 1 } }),
      prisma.person.count(),
    ]);

  // اقتراح أب بديل: إن كان لكل الأبناء الظاهرين والدٌ آخر مشترك واحد
  let suggestedTreeParentId: string | null = null;
  let suggestedTreeParentName: string | null = null;
  if (treeChildren.length > 0) {
    const childIds = treeChildren.map((c) => c.id);
    const links = await prisma.parentChild.findMany({
      where: { childId: { in: childIds }, parentId: { not: id } },
      select: { childId: true, parentId: true },
    });
    // الآباء البديلون لكل طفل
    const byChild = new Map<string, Set<string>>();
    for (const l of links) {
      if (!byChild.has(l.childId)) byChild.set(l.childId, new Set());
      byChild.get(l.childId)!.add(l.parentId);
    }
    // تقاطع الآباء البديلين عبر كل الأبناء
    let common: Set<string> | null = null;
    for (const cid of childIds) {
      const parents = byChild.get(cid) ?? new Set<string>();
      if (common === null) {
        common = new Set(parents);
      } else {
        const prev: Set<string> = common;
        common = new Set([...prev].filter((x) => parents.has(x)));
      }
    }
    if (common && common.size === 1) {
      suggestedTreeParentId = [...common][0]!;
      const p = await prisma.person.findUnique({
        where: { id: suggestedTreeParentId },
        select: { fullName: true, isArchived: true },
      });
      // نقترح فقط أبًا مرئيًا في الشجرة ولا يسبب دائرة (غير ذلك يخفي الأبناء)
      let usable = !!p && !p.isArchived && (await isReachableInTree(prisma, suggestedTreeParentId));
      for (const cid of childIds) {
        if (!usable) break;
        if (await treeChainReaches(prisma, suggestedTreeParentId, cid)) usable = false;
      }
      if (p && usable) suggestedTreeParentName = p.fullName;
      else {
        suggestedTreeParentId = null;
      }
    }
  }

  return {
    id: person.id,
    fullName: person.fullName,
    childrenCount,
    parentsCount,
    spousesCount,
    siblingsCount,
    treeChildren,
    isRoot: settings?.rootPersonId === id,
    isLastPerson: total <= 1,
    suggestedTreeParentId,
    suggestedTreeParentName,
  };
}

export interface DeleteOptions {
  confirmName?: string;
  /** جذر جديد مطلوب إذا كان المحذوف هو الجذر (ولم يكن آخر شخص). */
  newRootId?: string | null;
  /** أب شجري بديل يظهر تحته الأبناء (إن لم يُحدَّد يصبحون فروعًا مستقلة). */
  reparentTo?: string | null;
}

/**
 * حذف نهائي آمن لشخص واحد فقط داخل معاملة.
 * لا يحذف أي شخص آخر: علاقات ParentChild/Spouse/Sibling تُحذف عبر Cascade،
 * والأبناء الظاهرون تحته يُعاد ربطهم (لشخص محدّد) أو يصبحون بلا أب شجري.
 */
export async function hardDeletePerson(id: string, opts: DeleteOptions = {}) {
  const outcome = await prisma.$transaction(async (tx) => {
    const person = await tx.person.findUnique({ where: { id } });
    if (!person) throw new AppError("الشخص غير موجود", 404);

    if (opts.confirmName != null) {
      const given = opts.confirmName.replace(/\s+/g, " ").trim();
      const actual = person.fullName.replace(/\s+/g, " ").trim();
      if (given !== actual) {
        throw new AppError("الاسم المكتوب لا يطابق اسم الشخص", 400);
      }
    }

    const settings = await tx.appSettings.findUnique({ where: { id: 1 } });
    const total = await tx.person.count();
    const isRoot = settings?.rootPersonId === id;

    // معالجة الجذر
    if (isRoot) {
      if (total > 1) {
        if (!opts.newRootId) {
          throw new AppError(
            "هذا الشخص هو الجد الأكبر المعروض — اختر جذرًا جديدًا قبل الحذف",
            409,
          );
        }
        if (opts.newRootId === id) {
          throw new AppError("لا يمكن اختيار الشخص نفسه جذرًا جديدًا", 400);
        }
        const nr = await tx.person.findUnique({
          where: { id: opts.newRootId },
          select: { id: true, isArchived: true },
        });
        if (!nr || nr.isArchived) {
          throw new AppError("الجذر الجديد غير صالح", 400);
        }
        // الجذر الجديد يصبح جذر فرع (setRootPerson يتحقق منه أيضًا)
        await setRootPerson(tx, opts.newRootId);
      } else {
        // آخر شخص: امسح الجذر
        await tx.appSettings.update({
          where: { id: 1 },
          data: { rootPersonId: null },
        });
      }
    }

    // إعادة ربط الأبناء الظاهرين تحته
    const treeChildren = await tx.person.findMany({
      where: { treeParentId: id },
      select: { id: true },
    });
    if (treeChildren.length > 0) {
      let target: string | null = null;
      if (opts.reparentTo) {
        if (opts.reparentTo === id) {
          throw new AppError("لا يمكن جعل الشخص أبًا شجريًا لنفسه", 400);
        }
        if (treeChildren.some((c) => c.id === opts.reparentTo)) {
          throw new AppError("لا يمكن اختيار أحد الأبناء كأب شجري لإخوته", 400);
        }
        const rp = await tx.person.findUnique({
          where: { id: opts.reparentTo },
          select: { id: true, isArchived: true },
        });
        if (!rp || rp.isArchived) {
          throw new AppError("الأب الشجري البديل غير صالح", 400);
        }
        // لا دوائر: الأب البديل لا يجوز أن يكون من ذرية أحد الأبناء
        for (const c of treeChildren) {
          if (await treeChainReaches(tx, opts.reparentTo, c.id)) {
            throw new AppError("الأب الشجري البديل من ذرية أحد الأبناء", 400);
          }
        }
        // الأب غير المرئي (مثل الزوجة) يصبح جذر فرع حتى لا يختفي الأبناء
        await ensureReachable(tx, opts.reparentTo);
        target = opts.reparentTo;
      }
      // عند عدم تحديد أب بديل، يصبح الأبناء جذور فروع مستقلة (لا يُحذفون)
      await tx.person.updateMany({
        where: { treeParentId: id },
        data: { treeParentId: target, isBranchRoot: target === null },
      });
    }

    // آباء المحذوف تتغيّر كنيتهم بعد حذفه (كان ابنًا محتملًا للكنية)
    const parentLinks = await tx.parentChild.findMany({
      where: { childId: id },
      select: { parentId: true },
    });

    // طلبات تسجيل ابن جديد تبقى بعد حذف الأب، بلا ربط، حتى يرفضها المراجع.
    const detached = await tx.editRequest.updateMany({
      where: { personId: id, kind: "NEW_MEMBER" },
      data: { personId: null },
    });
    // حذف الشخص — علاقاته تُحذف تلقائيًا عبر Cascade (لا تمسّ أشخاصًا آخرين)
    await tx.person.delete({ where: { id } });
    for (const l of parentLinks) await recomputeKunyaFor(l.parentId, tx);
    return { photoId: person.photoId, detachedNewMembers: detached.count };
  });

  // تنظيف الصورة بعد نجاح المعاملة
  if (outcome.photoId) {
    await deletePhoto(outcome.photoId).catch(() => {});
  }
  if (outcome.detachedNewMembers > 0) {
    await recordAudit({
      action: "حذف شخص",
      entityType: "person",
      entityId: id,
      summary: "بقيت طلبات تسجيل الأفراد الجدد بعد حذف الأب، ولا تُعتمد إلا بإعادة الإرسال",
    });
  }
  return { deleted: true };
}
