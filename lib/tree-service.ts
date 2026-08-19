import { prisma } from "./db";
import { computeAge, yearsBetween } from "./age";
import type { Gender } from "./labels";

export interface TreeNode {
  id: string;
  fullName: string;
  gender: Gender;
  lifeStatus: "ALIVE" | "DECEASED";
  ageLabel: string;
  /** العمر الفعّال للفلترة (عمر الوفاة للمتوفى)، أو null إن كان مجهولًا. */
  age: number | null;
  residence: string | null;
  photoId: string | null;
  childCount: number;
  treeParentId: string | null;
}

function effectiveAge(
  birthDate: Date | null,
  lifeStatus: "ALIVE" | "DECEASED",
  deathDate: Date | null,
  now: Date,
): number | null {
  if (!birthDate) return null;
  if (lifeStatus === "DECEASED") {
    if (!deathDate) return null;
    return yearsBetween(birthDate, deathDate);
  }
  return yearsBetween(birthDate, now);
}

export interface TreePayload {
  nodes: TreeNode[];
  rootId: string | null;
}

/**
 * يبني حمولة الشجرة: فقط البيانات اللازمة للرسم. الحواف تُشتق من treeParentId.
 * يشمل الأشخاص غير المؤرشفين فقط.
 */
export async function buildTree(): Promise<TreePayload> {
  const people = await prisma.person.findMany({
    where: { isArchived: false },
    select: {
      id: true,
      fullName: true,
      gender: true,
      lifeStatus: true,
      birthDate: true,
      deathDate: true,
      residence: true,
      photoId: true,
      treeParentId: true,
    },
  });
  const now = new Date();

  const byId = new Map(people.map((p) => [p.id, p] as const));

  // عدّ الأبناء الشجريين + خريطة الأبناء لكل أب
  const childrenByParent = new Map<string, string[]>();
  for (const p of people) {
    if (p.treeParentId) {
      const arr = childrenByParent.get(p.treeParentId) ?? [];
      arr.push(p.id);
      childrenByParent.set(p.treeParentId, arr);
    }
  }

  // تحديد الجذر
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  let rootId = settings?.rootPersonId ?? null;
  if (!rootId || !byId.has(rootId)) {
    const candidate = people
      .filter((p) => !p.treeParentId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"))[0];
    rootId = candidate?.id ?? people[0]?.id ?? null;
  }

  // الشجرة = الجذر وذريّته فقط عبر treeParentId.
  // هذا يستبعد الأزواج والأشخاص غير المرتبطين من الرسم (يبقون في البحث/التفاصيل).
  const subtree = new Set<string>();
  if (rootId) {
    const stack = [rootId];
    while (stack.length) {
      const cur = stack.pop()!;
      if (subtree.has(cur)) continue;
      subtree.add(cur);
      for (const c of childrenByParent.get(cur) ?? []) stack.push(c);
    }
  }

  const nodes: TreeNode[] = people
    .filter((p) => subtree.has(p.id))
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      gender: p.gender,
      lifeStatus: p.lifeStatus,
      ageLabel: computeAge({
        birthDate: p.birthDate,
        lifeStatus: p.lifeStatus,
        deathDate: p.deathDate,
      }).label,
      age: effectiveAge(p.birthDate, p.lifeStatus, p.deathDate, now),
      residence: p.residence,
      photoId: p.photoId,
      childCount: (childrenByParent.get(p.id) ?? []).length,
      treeParentId: p.treeParentId,
    }));

  return { nodes, rootId };
}
