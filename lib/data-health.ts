// فحص صحة البيانات في الذاكرة. الوصول للشجرة يمرّ عبر reachabilityMap (نفس buildTree).
import { createHash } from "node:crypto";
import { normalizeArabicName } from "./arabic";
import { normalizeNamePart } from "./names";
import { reachabilityMap, type TreePosition } from "./tree-attach";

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
  SPOUSE_OUTSIDE: "لا إجراء — خارج الرسم عمدًا.",
  TREE_CYCLE: "راجع سلسلة الأب الشجري يدويًا. لا إصلاح تلقائي للدوائر.",
  LINEAGE_CYCLE: "راجع روابط الأب والأم يدويًا. لا إصلاح تلقائي للدوائر.",
  ROLE_GENDER_MISMATCH: "صحّح جنس الوالد أو نوع الرابط من بطاقة الشخص. لا إصلاح تلقائي.",
  ROOT_INVALID: "إظهار الجذر كفرع مستقل، أو اختر جذرًا صالحًا من الإعدادات.",
  TREE_LINEAGE_MISMATCH: "راجع الأب الشجري مقابل روابط النسب. لا دمج تلقائي.",
  DUPLICATE_CANDIDATE: "راجع التطابق يدويًا. لا دمج تلقائي.",
  MISSING_FORM_KEYS: "أكمل رقم الهوية وتاريخ الميلاد واسم الأم ليتمكنوا من نموذج العائلة.",
} as const;

function position(person: HealthPerson): TreePosition {
  return {
    isBranchRoot: person.isBranchRoot,
    treeParentId: person.treeParentId,
    isArchived: person.isArchived,
  };
}

function treeCycles(people: HealthPerson[]): string[][] {
  const byId = new Map(people.map((person) => [person.id, person]));
  const color = new Map<string, 0 | 1 | 2>();
  const cycles: string[][] = [];

  function walk(id: string, stack: string[]) {
    color.set(id, 1);
    stack.push(id);
    const parent = byId.get(id)?.treeParentId;
    if (parent && byId.has(parent)) {
      const state = color.get(parent) ?? 0;
      if (state === 1) {
        const at = stack.indexOf(parent);
        if (at >= 0) cycles.push(stack.slice(at));
      } else if (state === 0) walk(parent, stack);
    }
    stack.pop();
    color.set(id, 2);
  }

  for (const person of people) {
    if ((color.get(person.id) ?? 0) === 0) walk(person.id, []);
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

  function walk(id: string, stack: string[]) {
    color.set(id, 1);
    stack.push(id);
    for (const parent of parentsOf.get(id) ?? []) {
      const state = color.get(parent) ?? 0;
      if (state === 1) {
        const at = stack.indexOf(parent);
        if (at >= 0) cycles.push(stack.slice(at));
      } else if (state === 0) walk(parent, stack);
    }
    stack.pop();
    color.set(id, 2);
  }

  for (const id of active) {
    if ((color.get(id) ?? 0) === 0) walk(id, []);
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
  const get = (id: string) => {
    const person = byId.get(id);
    return person ? position(person) : undefined;
  };
  const reachable = reachabilityMap(active, get, input.rootPersonId);

  const childOf = new Set<string>();
  const recordedParents = new Set<string>();
  for (const link of input.parentLinks) {
    childOf.add(link.childId);
    recordedParents.add(`${link.parentId}>${link.childId}`);
  }
  const spouses = new Set<string>();
  for (const spouse of input.spouses) {
    spouses.add(spouse.personAId);
    spouses.add(spouse.personBId);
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

  const unreachable = new Set<string>();
  const outside: string[] = [];
  for (const person of people) {
    if (reachable.get(person.id)) continue;
    if (cycleMembers.has(person.id)) continue;
    if (spouses.has(person.id) && !childOf.has(person.id)) {
      outside.push(person.id);
      continue;
    }
    unreachable.add(person.id);
  }
  if (outside.length) {
    issues.push({
      code: "SPOUSE_OUTSIDE",
      severity: "INFO",
      personIds: outside,
      message: `${outside.length} خارج الرسم عمدًا (زوج بلا رابط ابن).`,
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
  const heads = [...unreachable].filter((id) => {
    const parent = byId.get(id)?.treeParentId;
    return !parent || !unreachable.has(parent);
  });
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

/** من سيُرقّى إلى جذر فرع، ومن سيصبح ظاهرًا بعد ذلك. لا يغيّر روابط النسب. */
export function planHealthRepair(
  input: HealthInput,
  scope: RepairScope,
): { promoteIds: string[]; people: { id: string; fullName: string }[] } {
  const report = scanDataHealth(input);
  const byId = new Map(input.people.filter((person) => !person.isArchived).map((person) => [person.id, person]));
  let promoteIds: string[] = [];

  if (scope.code === "ROOT_INVALID") {
    const issue = report.issues.find((item) => item.code === "ROOT_INVALID" && item.repairable);
    const root = input.rootPersonId ? byId.get(input.rootPersonId) : undefined;
    if (!issue || !root) {
      throw new Error("ROOT_NOT_REPAIRABLE");
    }
    promoteIds = [root.id];
  } else {
    const branches = report.issues.filter((item) => item.code === "UNREACHABLE_BRANCH" && item.repairable);
    const selected = scope.all
      ? branches
      : branches.filter((item) => item.personIds[0] === scope.personId || item.personIds.includes(scope.personId ?? ""));
    promoteIds = selected.map((item) => item.personIds[0]!).filter(Boolean);
  }

  const overrides = new Set(promoteIds);
  const get = (id: string): TreePosition | undefined => {
    const person = byId.get(id);
    if (!person) return undefined;
    if (overrides.has(id)) return { isBranchRoot: true, treeParentId: null, isArchived: false };
    return position(person);
  };
  const before = reachabilityMap(byId.keys(), (id) => {
    const person = byId.get(id);
    return person ? position(person) : undefined;
  }, input.rootPersonId);
  const after = reachabilityMap(byId.keys(), get, input.rootPersonId);
  const seen = new Set<string>();
  const people: { id: string; fullName: string }[] = [];
  for (const id of [...promoteIds, ...byId.keys()]) {
    if (seen.has(id)) continue;
    const person = byId.get(id);
    if (!person) continue;
    const shown = overrides.has(id) || (!before.get(id) && after.get(id));
    if (!shown) continue;
    seen.add(id);
    people.push({ id, fullName: person.fullName });
  }
  return { promoteIds, people };
}
