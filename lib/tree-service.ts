import { prisma } from "./db";
import { computeAge, yearsBetween, toISODate, todayInTimezone } from "./age";
import type { Gender } from "./labels";

export interface TreeNode {
  id: string;
  fullName: string;
  gender: Gender;
  lifeStatus: "ALIVE" | "DECEASED";
  maritalStatus: "SINGLE" | "MARRIED" | "DIVORCED" | "WIDOWED" | null;
  ageLabel: string;
  /** العمر الفعّال للفلترة (عمر الوفاة للمتوفى)، أو null إن كان مجهولًا. */
  age: number | null;
  /** تواريخ ISO لحساب العمر في تاريخ مرجعي على العميل (الفلاتر). */
  birthDate: string | null;
  deathDate: string | null;
  residence: string | null;
  country: string | null;
  districtRegion: string | null;
  governorate: string | null;
  city: string | null;
  neighborhood: string | null;
  photoId: string | null;
  kunya: string | null;
  posX: number | null;
  posY: number | null;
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

export interface BranchInfo {
  id: string;
  fullName: string;
  isPrimary: boolean;
}

export interface TreePayload {
  nodes: TreeNode[];
  /** الجذر الأساسي (نقطة البداية الافتراضية). */
  rootId: string | null;
  /** جذور جميع الفروع المستقلة (للتنقّل والاختيار). */
  roots: BranchInfo[];
}

/**
 * يبني حمولة الشجرة كـ"غابة": كل جذور الفروع المستقلة وذريّتها عبر treeParentId.
 * يستبعد الأزواج/غير المرتبطين (ليسوا جذور فروع ولا لهم أب شجري).
 */
export async function buildTree(): Promise<TreePayload> {
  const people = await prisma.person.findMany({
    where: { isArchived: false },
    select: {
      id: true,
      fullName: true,
      gender: true,
      lifeStatus: true,
      maritalStatus: true,
      birthDate: true,
      deathDate: true,
      residence: true,
      country: true,
      districtRegion: true,
      governorate: true,
      city: true,
      neighborhood: true,
      photoId: true,
      kunya: true,
      posX: true,
      posY: true,
      treeParentId: true,
      isBranchRoot: true,
    },
  });
  const settings = await prisma.appSettings.findUnique({ where: { id: 1 } });
  const now = todayInTimezone(settings?.timezone ?? process.env.APP_TIMEZONE ?? "Asia/Gaza");

  // خريطة الأبناء لكل أب شجري
  const childrenByParent = new Map<string, string[]>();
  for (const p of people) {
    if (p.treeParentId) {
      const arr = childrenByParent.get(p.treeParentId) ?? [];
      arr.push(p.id);
      childrenByParent.set(p.treeParentId, arr);
    }
  }

  const primaryId = settings?.rootPersonId ?? null;

  // جذور الفروع = الأشخاص المعلَّمون كجذور فرع (+ الجذر الأساسي احتياطًا)
  const branchRoots = people.filter(
    (p) => p.isBranchRoot || p.id === primaryId,
  );
  // إن لم توجد جذور معلّمة إطلاقًا، اعتبر كل من بلا أب شجري جذرًا (توافق قديم)
  const rootSeeds =
    branchRoots.length > 0
      ? branchRoots
      : people.filter((p) => !p.treeParentId);

  // الغابة = كل الجذور وذريّتها
  const forest = new Set<string>();
  const stack = rootSeeds.map((r) => r.id);
  while (stack.length) {
    const cur = stack.pop()!;
    if (forest.has(cur)) continue;
    forest.add(cur);
    for (const c of childrenByParent.get(cur) ?? []) stack.push(c);
  }

  // الجذر الأساسي الافتراضي
  let rootId = primaryId && forest.has(primaryId) ? primaryId : null;
  if (!rootId) {
    const candidate = rootSeeds
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName, "ar"))[0];
    rootId = candidate?.id ?? null;
  }

  // قائمة الفروع (الجذور)
  const roots: BranchInfo[] = rootSeeds
    .map((r) => ({
      id: r.id,
      fullName: r.fullName,
      isPrimary: r.id === rootId,
    }))
    .sort((a, b) => {
      if (a.isPrimary) return -1;
      if (b.isPrimary) return 1;
      return a.fullName.localeCompare(b.fullName, "ar");
    });

  const nodes: TreeNode[] = people
    .filter((p) => forest.has(p.id))
    .map((p) => ({
      id: p.id,
      fullName: p.fullName,
      gender: p.gender,
      lifeStatus: p.lifeStatus,
      maritalStatus: p.maritalStatus,
      ageLabel: computeAge({
        birthDate: p.birthDate,
        lifeStatus: p.lifeStatus,
        deathDate: p.deathDate,
        now,
      }).label,
      age: effectiveAge(p.birthDate, p.lifeStatus, p.deathDate, now),
      birthDate: toISODate(p.birthDate),
      deathDate: toISODate(p.deathDate),
      residence: p.residence,
      country: p.country,
      districtRegion: p.districtRegion,
      governorate: p.governorate,
      city: p.city,
      neighborhood: p.neighborhood,
      photoId: p.photoId,
      kunya: p.kunya,
      posX: p.posX,
      posY: p.posY,
      childCount: (childrenByParent.get(p.id) ?? []).length,
      treeParentId: p.treeParentId,
    }));

  return { nodes, rootId, roots };
}
