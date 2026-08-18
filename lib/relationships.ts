// منطق العلاقات النقي: كشف الدوائر، استنتاج الإخوة، وترتيب الأزواج المتماثلة.
// دوال خالصة تعمل على خرائط في الذاكرة حتى تكون قابلة للاختبار بلا قاعدة بيانات.

/** يرتّب معرّفين ترتيبًا ثابتًا لتخزين العلاقات المتماثلة (زوج/أخ) بلا تكرار. */
export function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * هل ستُنشئ علاقة (parentId -> childId) دائرة في شجرة النسب؟
 * getParents(id) يعيد معرّفات آباء/أمهات الشخص المباشرين.
 * تحدث الدائرة إذا كان الطفل هو نفسه الوالد، أو كان الطفل سلفًا للوالد.
 */
export function wouldCreateAncestryCycle(
  parentId: string,
  childId: string,
  getParents: (id: string) => string[],
): boolean {
  if (parentId === childId) return true;
  // نصعد من الوالد نحو أسلافه؛ إن وصلنا إلى الطفل فهناك دائرة.
  const stack = [parentId];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop() as string;
    if (cur === childId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const p of getParents(cur)) stack.push(p);
  }
  return false;
}

/**
 * هل سيُنشئ ضبط treeParent (childId.treeParent = newParentId) دائرة؟
 * getTreeParent(id) يعيد معرّف الأب الشجري المباشر أو null.
 */
export function wouldCreateTreeCycle(
  childId: string,
  newParentId: string,
  getTreeParent: (id: string) => string | null,
): boolean {
  if (childId === newParentId) return true;
  let cur: string | null = newParentId;
  const seen = new Set<string>();
  while (cur) {
    if (cur === childId) return true;
    if (seen.has(cur)) break;
    seen.add(cur);
    cur = getTreeParent(cur);
  }
  return false;
}

export interface ParentChildEdge {
  parentId: string;
  childId: string;
}

/**
 * يستنتج معرّفات إخوة/أخوات شخص من الآباء المشتركين (نصف/كامل).
 * لا يشمل الشخص نفسه، ولا يكرّر.
 */
export function inferSiblingIds(
  personId: string,
  edges: ParentChildEdge[],
): string[] {
  const parentsOf = new Map<string, Set<string>>();
  const childrenOf = new Map<string, Set<string>>();
  for (const e of edges) {
    if (!parentsOf.has(e.childId)) parentsOf.set(e.childId, new Set());
    parentsOf.get(e.childId)!.add(e.parentId);
    if (!childrenOf.has(e.parentId)) childrenOf.set(e.parentId, new Set());
    childrenOf.get(e.parentId)!.add(e.childId);
  }
  const myParents = parentsOf.get(personId) ?? new Set<string>();
  const siblings = new Set<string>();
  for (const parent of myParents) {
    for (const child of childrenOf.get(parent) ?? []) {
      if (child !== personId) siblings.add(child);
    }
  }
  return [...siblings];
}
