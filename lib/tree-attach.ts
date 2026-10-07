// نقطة الكتابة الوحيدة لموقع الشخص في الشجرة (treeParentId / isBranchRoot).
// كل مسار يغيّر الأب الشجري يمرّ من هنا حتى لا يختفي فرع من العرض.
import { AppError } from "./api";
import type { Db } from "./people";

export interface TreePosition {
  isBranchRoot: boolean;
  treeParentId: string | null;
  isArchived: boolean;
}

/**
 * منطق نقي (نفس منطق buildTree): الشخص مرئي إذا لم يكن مؤرشفًا وكان جذر فرع،
 * أو وصلت سلسلة آبائه الشجريين إلى جذر فرع دون مرور بمؤرشف أو دائرة.
 * rootPersonId (AppSettings) يُعامَل كجذر أيضًا لأن buildTree يعتبره بذرة.
 */
export function isReachableInMap(
  personId: string,
  get: (id: string) => TreePosition | undefined,
  rootPersonId: string | null = null,
): boolean {
  let cur: string | null = personId;
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) return false;
    seen.add(cur);
    const p = get(cur);
    if (!p || p.isArchived) return false;
    if (p.isBranchRoot || cur === rootPersonId) return true;
    cur = p.treeParentId;
  }
  return false;
}

/**
 * نفس isReachableInMap لكل المعرّفات، مع تذكّر النتيجة.
 * سلسلة طولها آلاف لا تُعاد من الجذر عند كل شخص.
 */
export function reachabilityMap(
  ids: Iterable<string>,
  get: (id: string) => TreePosition | undefined,
  rootPersonId: string | null = null,
): Map<string, boolean> {
  const memo = new Map<string, boolean>();

  function resolve(start: string): boolean {
    const cached = memo.get(start);
    if (cached !== undefined) return cached;
    const chain: string[] = [];
    const seen = new Set<string>();
    let cur: string | null = start;
    let result = false;
    while (cur) {
      const known = memo.get(cur);
      if (known !== undefined) {
        result = known;
        break;
      }
      if (seen.has(cur)) {
        result = false;
        break;
      }
      seen.add(cur);
      chain.push(cur);
      const person = get(cur);
      if (!person || person.isArchived) {
        result = false;
        break;
      }
      if (person.isBranchRoot || cur === rootPersonId) {
        result = true;
        break;
      }
      cur = person.treeParentId;
    }
    for (const id of chain) memo.set(id, result);
    return result;
  }

  const out = new Map<string, boolean>();
  for (const id of ids) out.set(id, resolve(id));
  return out;
}

/** هل الشخص مرئي في الشجرة؟ المؤرشف غير مرئي، والجذر الأساسي (AppSettings) مرئي. */
export async function isReachableInTree(db: Db, personId: string): Promise<boolean> {
  const settings = await db.appSettings.findUnique({
    where: { id: 1 },
    select: { rootPersonId: true },
  });
  const rootPersonId = settings?.rootPersonId ?? null;
  let cur: string | null = personId;
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) return false;
    seen.add(cur);
    const p: TreePosition | null = await db.person.findUnique({
      where: { id: cur },
      select: { isBranchRoot: true, treeParentId: true, isArchived: true },
    });
    if (!p || p.isArchived) return false;
    if (p.isBranchRoot || cur === rootPersonId) return true;
    cur = p.treeParentId;
  }
  return false;
}

/** يصعد سلسلة الأب الشجري؛ إن وصل إلى targetId فهناك دائرة في شجرة العرض. */
export async function treeChainReaches(
  db: Db,
  startId: string | null,
  targetId: string,
): Promise<boolean> {
  let cur = startId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === targetId) return true;
    if (seen.has(cur)) break;
    seen.add(cur);
    const p: { treeParentId: string | null } | null = await db.person.findUnique({
      where: { id: cur },
      select: { treeParentId: true },
    });
    cur = p?.treeParentId ?? null;
  }
  return false;
}

/**
 * إن لم يكن الشخص مرئيًا يصبح جذر فرع (لا يمسّ موقعه إن كان مرئيًا).
 * نُفرغ treeParentId أيضًا: جذر الفرع بلا أب شجري، وإلا ظهر كجذر وكابن معًا. لا تضيع معلومة
 * النسب (رابط ParentChild يبقى)، وغير المرئي أصلًا كان أبوه الشجري مؤرشفًا/دائريًا.
 */
export async function ensureReachable(db: Db, personId: string): Promise<void> {
  if (await isReachableInTree(db, personId)) return;
  await db.person.update({
    where: { id: personId },
    data: { isBranchRoot: true, treeParentId: null },
  });
}

/**
 * يجعل parentId الأب الشجري للطفل. يرفض الدوائر والأب المؤرشف،
 * ويرقّي الأب إلى جذر فرع إن كان غير مرئي حتى لا يختفي الطفل وذريته.
 */
export async function attachUnderTreeParent(
  db: Db,
  childId: string,
  parentId: string,
): Promise<void> {
  if (childId === parentId) {
    throw new AppError("لا يمكن جعل الشخص أبًا شجريًا لنفسه", 400);
  }
  const parent = await db.person.findUnique({
    where: { id: parentId },
    select: { isArchived: true },
  });
  if (!parent) throw new AppError("الشخص غير موجود", 404);
  if (parent.isArchived) {
    throw new AppError("لا يمكن ربط الفرع بشخص مؤرشف", 409);
  }
  if (await treeChainReaches(db, parentId, childId)) {
    throw new AppError("لا يمكن ربط الفرع لأنه سيسبب دائرة في الشجرة", 409);
  }
  await ensureReachable(db, parentId);
  await db.person.update({
    where: { id: childId },
    data: { treeParentId: parentId, isBranchRoot: false },
  });
}

/** يفكّ الشخص ليصبح جذر فرع مستقل (يبقى مرئيًا مع ذريته). */
export async function detachToBranchRoot(db: Db, personId: string): Promise<void> {
  const exists = await db.person.findUnique({
    where: { id: personId },
    select: { id: true },
  });
  if (!exists) throw new AppError("الشخص غير موجود", 404);
  await db.person.update({
    where: { id: personId },
    data: { treeParentId: null, isBranchRoot: true },
  });
}
