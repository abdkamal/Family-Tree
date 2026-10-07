// منطق نقي لإصلاح الأشخاص المخفيين من الشجرة (يستخدمه scripts/repair-orphans.ts وفحص صحة البيانات).

export interface RepairPerson {
  id: string;
  fullName: string;
  isArchived: boolean;
  isBranchRoot: boolean;
  treeParentId: string | null;
}

export interface RepairPlan {
  /**
   * أشخاص سيُعلَّمون جذور فرع (isBranchRoot=true) ويُفرَغ أبوهم الشجري (treeParentId=null):
   * جذر الفرع لا أب شجري له وإلا ظهر جذرًا وابنًا معًا. رابط النسب ParentChild لا يُمسّ.
   */
  promote: { id: string; fullName: string; reason: string }[];
  /** غير مرئيين لكن بلا أبناء شجريين ولا أب شجري: أزواج/أقارب خارج الشجرة عادةً (لا يُغيَّرون). */
  unattached: { id: string; fullName: string }[];
  /** أعضاء دوائر في treeParentId — تحتاج مراجعة يدوية. */
  cycles: { id: string; fullName: string }[];
}

/**
 * يحسب الإصلاح بنفس منطق buildTree (rootPersonId بذرة أيضًا). يرقّي غير المؤرشف غير المرئي إذا:
 * - لا أب شجري له ولديه أبناء شجريون (فرع يتيم)، أو
 * - أبوه الشجري مؤرشف/محذوف.
 * ويرقّي الجذر الأساسي إن لم يكن isBranchRoot (buildTree يراه بذرة، لكن بقية الشيفرة تفحص العلم).
 * مع includeUnattached يرقّي أيضًا من لا أب شجري له ولا أبناء.
 */
export interface TreeMember {
  id: string;
  isArchived: boolean;
  isBranchRoot: boolean;
  treeParentId: string | null;
}

/**
 * من يظهر في buildTree: جذور الفروع (والجذر الأساسي) وذريتهم.
 * إن لم يوجد أي جذر ولا rootPersonId، كل من بلا أب شجري بذرة (التوافق القديم).
 */
export function visibleInTree(people: TreeMember[], rootPersonId: string | null): Set<string> {
  const active = people.filter((person) => !person.isArchived);
  const activeIds = new Set(active.map((person) => person.id));
  const branchRoots = active.filter((person) => person.isBranchRoot || person.id === rootPersonId);
  const seeds = branchRoots.length > 0 ? branchRoots : active.filter((person) => !person.treeParentId);
  const children = new Map<string, string[]>();
  for (const person of active) {
    if (!person.treeParentId || !activeIds.has(person.treeParentId)) continue;
    const list = children.get(person.treeParentId) ?? [];
    list.push(person.id);
    children.set(person.treeParentId, list);
  }
  const forest = new Set<string>();
  const stack = seeds.map((seed) => seed.id);
  while (stack.length) {
    const cur = stack.pop()!;
    if (forest.has(cur) || !activeIds.has(cur)) continue;
    forest.add(cur);
    for (const child of children.get(cur) ?? []) stack.push(child);
  }
  return forest;
}

/** لا جذور فروع ولا جذر أساسي: الشجرة كلها على بذور «بلا أب شجري». */
export function usesLegacyFallback(people: TreeMember[], rootPersonId: string | null): boolean {
  return !people.some((person) => !person.isArchived && (person.isBranchRoot || person.id === rootPersonId));
}

export function planOrphanRepair(
  people: RepairPerson[],
  opts: { includeUnattached?: boolean; rootPersonId?: string | null } = {},
): RepairPlan {
  const rootPersonId = opts.rootPersonId ?? null;
  const byId = new Map(people.map((p) => [p.id, p]));
  const hasTreeChildren = new Set<string>();
  for (const p of people) {
    if (!p.isArchived && p.treeParentId) hasTreeChildren.add(p.treeParentId);
  }
  const visible = visibleInTree(people, rootPersonId);
  const plan: RepairPlan = { promote: [], unattached: [], cycles: [] };

  const root = rootPersonId ? byId.get(rootPersonId) : undefined;
  if (root && !root.isArchived && !root.isBranchRoot) {
    plan.promote.push({
      id: root.id,
      fullName: root.fullName,
      reason: "الجذر الأساسي ليس معلَّمًا كجذر فرع",
    });
  }

  for (const p of people) {
    if (p.isArchived || p.id === root?.id) continue;
    if (visible.has(p.id)) continue;
    if (p.treeParentId) {
      const parent = byId.get(p.treeParentId);
      if (!parent || parent.isArchived) {
        plan.promote.push({ id: p.id, fullName: p.fullName, reason: "أبوه الشجري مؤرشف أو محذوف" });
      } else if (inTreeCycle(p.id, byId)) {
        plan.cycles.push({ id: p.id, fullName: p.fullName });
      }
      continue;
    }
    if (hasTreeChildren.has(p.id)) {
      plan.promote.push({ id: p.id, fullName: p.fullName, reason: "فرع يتيم: له أبناء شجريون وليس جذر فرع" });
    } else if (opts.includeUnattached) {
      plan.promote.push({ id: p.id, fullName: p.fullName, reason: "غير مرتبط بالشجرة (--include-unattached)" });
    } else {
      plan.unattached.push({ id: p.id, fullName: p.fullName });
    }
  }
  return plan;
}

function inTreeCycle(startId: string, byId: Map<string, RepairPerson>): boolean {
  const seen = new Set<string>();
  let cur: string | null = startId;
  while (cur) {
    if (seen.has(cur)) return cur === startId;
    seen.add(cur);
    cur = byId.get(cur)?.treeParentId ?? null;
  }
  return false;
}
