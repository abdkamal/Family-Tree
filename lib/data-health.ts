// فحص صحة البيانات في الذاكرة. الوصول للشجرة يمرّ عبر reachabilityMap (نفس buildTree).
import { createHash } from "node:crypto";
import { normalizeArabicName } from "./arabic";
import { normalizeNamePart } from "./names";
import { usesLegacyFallback, visibleInTree } from "./tree-repair";

export type HealthSeverity = "ERROR" | "WARNING" | "INFO";

export interface HealthPerson {
  id: string;
  fullName: string;
  gender: "MALE" | "FEMALE";
  lifeStatus: "ALIVE" | "DECEASED";
  isArchived: boolean;
  isBranchRoot: boolean;
  treeParentId: string | null;
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
  /** YYYY-MM-DD أو null */
  birthDate: string | null;
  nationalId: string | null;
  motherName: string | null;
}

export interface HealthLink {
  parentId: string;
  childId: string;
  parentRole: "FATHER" | "MOTHER";
}

export interface HealthSpouse {
  personAId: string;
  personBId: string;
}

export interface HealthInput {
  people: HealthPerson[];
  parentLinks: HealthLink[];
  spouses: HealthSpouse[];
  rootPersonId: string | null;
}

export interface HealthIssue {
  code:
    | "UNREACHABLE_BRANCH"
    | "SPOUSE_OUTSIDE"
    | "TREE_CYCLE"
    | "LINEAGE_CYCLE"
    | "ROLE_GENDER_MISMATCH"
    | "ROOT_INVALID"
    | "TREE_LINEAGE_MISMATCH"
    | "DUPLICATE_CANDIDATE"
    | "MISSING_FORM_KEYS";
  severity: HealthSeverity;
  personIds: string[];
  message: string;
  action: string;
  /** إصلاح مسموح: ترقية جذر فرع فقط، بلا إنشاء آباء أو دمج. */
  repairable: boolean;
}

export interface HealthReport {
  issues: HealthIssue[];
  errors: number;
  warnings: number;
  info: number;
}

export type RepairCode = "UNREACHABLE_BRANCH" | "ROOT_INVALID";

export interface RepairScope {
  code: RepairCode;
  /** رأس فرع واحد. غيابه مع all يصلح كل الفروع غير الواصلة. */
  personId?: string;
  all?: boolean;
}

const ACTIONS = {
  UNREACHABLE_BRANCH: "إظهار كفرع مستقل بعد أخذ نسخة احتياطية. لا يُنشأ أب ولا يُدمج أحد.",
  SPOUSE_OUTSIDE: "لا إجراء. هؤلاء بلا موضع في الشجرة ولا أبناء شجريين، فهم خارج الرسم عمدًا.",
  TREE_CYCLE: "راجع سلسلة الأب الشجري يدويًا. لا إصلاح تلقائي للدوائر.",
  LINEAGE_CYCLE: "راجع روابط الأب والأم يدويًا. لا إصلاح تلقائي للدوائر.",
  ROLE_GENDER_MISMATCH: "صحّح جنس الوالد أو نوع الرابط من بطاقة الشخص. لا إصلاح تلقائي.",
  ROOT_INVALID: "تعليم الجذر كجذر فرع دون مسح أبيه الشجري، أو اختر جذرًا صالحًا من الإعدادات.",
  TREE_LINEAGE_MISMATCH: "راجع الأب الشجري مقابل روابط النسب. لا دمج تلقائي.",
  DUPLICATE_CANDIDATE: "راجع التطابق يدويًا. لا دمج تلقائي.",
  MISSING_FORM_KEYS: "أكمل رقم الهوية وتاريخ الميلاد واسم الأم ليتمكنوا من نموذج العائلة.",
} as const;

function treeCycles(people: HealthPerson[]): string[][] {
  const parentOf = new Map(people.map((person) => [person.id, person.treeParentId]));
  const color = new Map<string, 0 | 1 | 2>();
  const cycles: string[][] = [];
  for (const person of people) {
    if ((color.get(person.id) ?? 0) !== 0) continue;
    const stack: string[] = [];
    let cur: string | undefined = person.id;
    while (cur && (color.get(cur) ?? 0) === 0) {
      color.set(cur, 1);
      stack.push(cur);
      const parent = parentOf.get(cur);
      if (!parent || !parentOf.has(parent)) break;
      const state = color.get(parent) ?? 0;
      if (state === 1) {
        const at = stack.indexOf(parent);
        if (at >= 0) cycles.push(stack.slice(at));
        break;
      }
      if (state === 2) break;
      cur = parent;
    }
    for (const id of stack) color.set(id, 2);
  }
  return cycles;
}

function lineageCycles(links: HealthLink[], active: Set<string>): string[][] {
  const parentsOf = new Map<string, string[]>();
  for (const link of links) {
    if (!active.has(link.childId) || !active.has(link.parentId)) continue;
    const list = parentsOf.get(link.childId) ?? [];
    list.push(link.parentId);
    parentsOf.set(link.childId, list);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const cycles: string[][] = [];
  for (const start of active) {
    if ((color.get(start) ?? 0) !== 0) continue;
    const path: string[] = [start];
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }];
    color.set(start, 1);
    while (stack.length) {
      const frame = stack[stack.length - 1]!;
      const parents = parentsOf.get(frame.id) ?? [];
      if (frame.next >= parents.length) {
        color.set(frame.id, 2);
        path.pop();
        stack.pop();
        continue;
      }
      const parent = parents[frame.next++]!;
      const state = color.get(parent) ?? 0;
      if (state === 1) {
        const at = path.indexOf(parent);
        if (at >= 0) cycles.push(path.slice(at));
        continue;
      }
      if (state === 0) {
        color.set(parent, 1);
        path.push(parent);
        stack.push({ id: parent, next: 0 });
      }
    }
  }
  return cycles;
}

function nameKey(person: HealthPerson): string {
  return [person.firstName, person.fatherName, person.grandfatherName, person.familyName]
    .map((part) => normalizeArabicName(normalizeNamePart(part) ?? ""))
    .join("|");
}

/** بصمة الحقول التي يقرأها الإصلاح. أي تغيير يُلغي المعاينة. */
export function dataFingerprint(input: HealthInput): string {
  const lines = [
    `root:${input.rootPersonId ?? ""}`,
    ...input.people
      .map((person) =>
        [
          person.id,
          person.isArchived ? 1 : 0,
          person.isBranchRoot ? 1 : 0,
          person.treeParentId ?? "",
          person.gender,
          person.lifeStatus,
          person.birthDate ?? "",
          person.nationalId ?? "",
          person.motherName ?? "",
          person.firstName ?? "",
          person.fatherName ?? "",
          person.grandfatherName ?? "",
          person.familyName ?? "",
        ].join("|"),
      )
      .sort(),
    ...input.parentLinks
      .map((link) => `${link.parentId}>${link.childId}:${link.parentRole}`)
      .sort(),
    ...input.spouses.map((spouse) => `${spouse.personAId}~${spouse.personBId}`).sort(),
  ];
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export function scanDataHealth(input: HealthInput): HealthReport {
  const people = input.people.filter((person) => !person.isArchived);
  const byId = new Map(people.map((person) => [person.id, person]));
  const active = new Set(people.map((person) => person.id));
  const visible = visibleInTree(people, input.rootPersonId);

  const recordedParents = new Set<string>();
  for (const link of input.parentLinks) {
    recordedParents.add(`${link.parentId}>${link.childId}`);
  }

  const cycleMembers = new Set<string>();
  const issues: HealthIssue[] = [];

  for (const members of treeCycles(people)) {
    for (const id of members) cycleMembers.add(id);
    issues.push({
      code: "TREE_CYCLE",
      severity: "ERROR",
      personIds: members,
      message: `دائرة في الأب الشجري (${members.length} أشخاص). لا يُصلح هذا تلقائيًا.`,
      action: ACTIONS.TREE_CYCLE,
      repairable: false,
    });
  }

  for (const members of lineageCycles(input.parentLinks, active)) {
    issues.push({
      code: "LINEAGE_CYCLE",
      severity: "ERROR",
      personIds: members,
      message: `دائرة في روابط النسب (${members.length} أشخاص). لا يُصلح هذا تلقائيًا.`,
      action: ACTIONS.LINEAGE_CYCLE,
      repairable: false,
    });
  }

  const genderIds: string[] = [];
  for (const link of input.parentLinks) {
    const parent = byId.get(link.parentId);
    if (!parent) continue;
    const mismatch =
      (link.parentRole === "FATHER" && parent.gender === "FEMALE") ||
      (link.parentRole === "MOTHER" && parent.gender === "MALE");
    if (!mismatch) continue;
    genderIds.push(parent.id, link.childId);
  }
  if (genderIds.length) {
    issues.push({
      code: "ROLE_GENDER_MISMATCH",
      severity: "ERROR",
      personIds: [...new Set(genderIds)],
      message: "رابط أب من أنثى أو رابط أم من ذكر.",
      action: ACTIONS.ROLE_GENDER_MISMATCH,
      repairable: false,
    });
  }

  if (input.rootPersonId) {
    const root = byId.get(input.rootPersonId);
    if (!root || root.isArchived || !root.isBranchRoot) {
      issues.push({
        code: "ROOT_INVALID",
        severity: "ERROR",
        personIds: root ? [root.id] : [input.rootPersonId],
        message: !root
          ? "الجذر الأساسي مفقود أو مؤرشف."
          : "الجذر الأساسي غير معلَّم كجذر فرع.",
        action: ACTIONS.ROOT_INVALID,
        repairable: !!root && !root.isArchived,
      });
    }
  }

  const hasTreeChildren = new Set<string>();
  for (const person of people) {
    if (person.treeParentId) hasTreeChildren.add(person.treeParentId);
  }
  const unreachable = new Set<string>();
  const outside: string[] = [];
  const heads: string[] = [];
  for (const person of people) {
    if (visible.has(person.id) || cycleMembers.has(person.id)) continue;
    if (person.treeParentId) {
      const parent = byId.get(person.treeParentId);
      // رأس السلسلة المكسورة فقط: أبوه مؤرشف أو مفقود. المتزوج هنا يُصلح هو لا أبناؤه.
      if (!parent || parent.isArchived) heads.push(person.id);
      unreachable.add(person.id);
      continue;
    }
    if (hasTreeChildren.has(person.id)) {
      heads.push(person.id);
      unreachable.add(person.id);
      continue;
    }
    outside.push(person.id);
  }
  if (outside.length) {
    issues.push({
      code: "SPOUSE_OUTSIDE",
      severity: "INFO",
      personIds: outside,
      message: `${outside.length} خارج الرسم عمدًا (بلا موضع في الشجرة ولا أبناء).`,
      action: ACTIONS.SPOUSE_OUTSIDE,
      repairable: false,
    });
  }

  const childrenByParent = new Map<string, string[]>();
  for (const person of people) {
    if (!person.treeParentId) continue;
    const list = childrenByParent.get(person.treeParentId) ?? [];
    list.push(person.id);
    childrenByParent.set(person.treeParentId, list);
  }
  for (const head of heads) {
    const personIds: string[] = [];
    const stack = [head];
    const seen = new Set<string>();
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || !unreachable.has(id)) continue;
      seen.add(id);
      personIds.push(id);
      for (const child of childrenByParent.get(id) ?? []) stack.push(child);
    }
    const headName = byId.get(head)?.fullName ?? head;
    issues.push({
      code: "UNREACHABLE_BRANCH",
      severity: "ERROR",
      personIds,
      message: `فرع غير ظاهر في الشجرة، رأسه ${headName}.`,
      action: ACTIONS.UNREACHABLE_BRANCH,
      repairable: true,
    });
  }

  const mismatch: string[] = [];
  for (const person of people) {
    if (!person.treeParentId || !byId.has(person.treeParentId)) continue;
    if (!recordedParents.has(`${person.treeParentId}>${person.id}`)) mismatch.push(person.id);
  }
  if (mismatch.length) {
    issues.push({
      code: "TREE_LINEAGE_MISMATCH",
      severity: "WARNING",
      personIds: mismatch,
      message: `${mismatch.length} أشخاص أبوهم الشجري ليس أبًا أو أمًا مسجّلة في النسب.`,
      action: ACTIONS.TREE_LINEAGE_MISMATCH,
      repairable: false,
    });
  }

  const groups = new Map<string, string[]>();
  for (const person of people) {
    if (!person.birthDate) continue;
    const key = `${nameKey(person)}|${person.birthDate}`;
    const list = groups.get(key) ?? [];
    list.push(person.id);
    groups.set(key, list);
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    issues.push({
      code: "DUPLICATE_CANDIDATE",
      severity: "WARNING",
      personIds: ids,
      message: `${ids.length} أشخاص يتطابق اسمهم الرباعي وتاريخ ميلادهم. راجعهم يدويًا.`,
      action: ACTIONS.DUPLICATE_CANDIDATE,
      repairable: false,
    });
  }

  const missing = people.filter(
    (person) =>
      person.lifeStatus === "ALIVE" &&
      (!person.nationalId || !person.birthDate || !normalizeNamePart(person.motherName)),
  );
  if (missing.length) {
    issues.push({
      code: "MISSING_FORM_KEYS",
      severity: "INFO",
      personIds: missing.map((person) => person.id),
      message: `${missing.length} أحياء تنقصهم الهوية أو تاريخ الميلاد أو اسم الأم، فلا يستطيعون نموذج العائلة.`,
      action: ACTIONS.MISSING_FORM_KEYS,
      repairable: false,
    });
  }

  const rank = { ERROR: 0, WARNING: 1, INFO: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.code.localeCompare(b.code));
  return {
    issues,
    errors: issues.filter((issue) => issue.severity === "ERROR").length,
    warnings: issues.filter((issue) => issue.severity === "WARNING").length,
    info: issues.filter((issue) => issue.severity === "INFO").length,
  };
}

export interface HealthRepairPlan {
  promoteIds: string[];
  /** للجذر الأساسي: لا نمسح treeParentId. لباقي الإصلاح نفصله ليصبح جذر فرع. */
  clearTreeParent: boolean;
  people: { id: string; fullName: string }[];
  note: string | null;
}

/** من سيُرقّى إلى جذر فرع، ومن سيصبح ظاهرًا بعد ذلك. لا يغيّر روابط النسب. */
export function planHealthRepair(input: HealthInput, scope: RepairScope): HealthRepairPlan {
  const report = scanDataHealth(input);
  const active = input.people.filter((person) => !person.isArchived);
  const byId = new Map(active.map((person) => [person.id, person]));
  let promoteIds: string[] = [];
  let note: string | null = null;
  const clearTreeParent = scope.code !== "ROOT_INVALID";

  if (scope.code === "ROOT_INVALID") {
    const issue = report.issues.find((item) => item.code === "ROOT_INVALID" && item.repairable);
    const root = input.rootPersonId ? byId.get(input.rootPersonId) : undefined;
    if (!issue || !root) {
      throw new Error("ROOT_NOT_REPAIRABLE");
    }
    promoteIds = [root.id];
    note = "سيُعلَّم الجذر كجذر فرع فقط، ويبقى أبوه الشجري كما هو.";
  } else {
    const branches = report.issues.filter((item) => item.code === "UNREACHABLE_BRANCH" && item.repairable);
    const selected = scope.all
      ? branches
      : branches.filter((item) => item.personIds[0] === scope.personId || item.personIds.includes(scope.personId ?? ""));
    promoteIds = selected.map((item) => item.personIds[0]!).filter(Boolean);
    if (promoteIds.length && usesLegacyFallback(active, input.rootPersonId)) {
      const seeds = active.filter((person) => !person.treeParentId).map((person) => person.id);
      promoteIds = [...new Set([...promoteIds, ...seeds])];
      note = "لا توجد جذور فروع. سيُعلَّم كل من يظهر اليوم كبداية شجرة حتى لا يختفي أحد.";
    }
  }

  const overrides = new Set(promoteIds);
  const before = visibleInTree(active, input.rootPersonId);
  const afterPeople = active.map((person) =>
    overrides.has(person.id)
      ? { ...person, isBranchRoot: true, treeParentId: clearTreeParent ? null : person.treeParentId }
      : person,
  );
  const after = visibleInTree(afterPeople, input.rootPersonId);
  const seen = new Set<string>();
  const people: { id: string; fullName: string }[] = [];
  for (const id of [...promoteIds, ...byId.keys()]) {
    if (seen.has(id)) continue;
    const person = byId.get(id);
    if (!person) continue;
    const shown = overrides.has(id) || (!before.has(id) && after.has(id));
    if (!shown) continue;
    seen.add(id);
    people.push({ id, fullName: person.fullName });
  }
  return { promoteIds, clearTreeParent, people, note };
}
