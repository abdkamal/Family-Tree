import { prisma } from "./db";
import { AppError } from "./api";
import { createPerson, type Db } from "./people";
import { recomputeKunyaFor } from "./kunya-service";
import { orderedPair } from "./relationships";
import { parentRoleFromGender } from "./labels";
import type { PersonInput } from "./validation";
import type { ParentRole, Person } from "@prisma/client";

export interface SpouseMotherAssignment {
  motherId: string | null;
  fatherId: string | null;
  motherName: string | null;
  fatherName: string | null;
  linkedChildren: { id: string; name: string }[];
  preservedMothers: number;
  skippedDates: number;
  reason: "completed" | "multiple-spouses" | "not-applicable";
}

/** يصعد سلسلة الآباء من startId؛ إن وصل إلى targetId فهناك دائرة نسب. */
async function ancestryReaches(
  db: Db,
  startId: string,
  targetId: string,
): Promise<boolean> {
  const stack = [startId];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === targetId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const parents = await db.parentChild.findMany({
      where: { childId: cur },
      select: { parentId: true },
    });
    for (const p of parents) stack.push(p.parentId);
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
    const p = await db.person.findUnique({
      where: { id: cur },
      select: { treeParentId: true },
    });
    cur = p?.treeParentId ?? null;
  }
  return false;
}

async function getPerson(db: Db, id: string) {
  const p = await db.person.findUnique({ where: { id } });
  if (!p) throw new AppError("الشخص غير موجود", 404);
  return p;
}

/** ينشئ رابط أب-ابن مع كل عمليات التحقق. لا يغيّر الأب الشجري. */
export async function linkParentChild(
  db: Db,
  parentId: string,
  childId: string,
  parentRole: ParentRole,
) {
  if (parentId === childId) throw new AppError("لا يمكن ربط الشخص بنفسه", 400);

  const dup = await db.parentChild.findUnique({
    where: { parentId_childId: { parentId, childId } },
  });
  if (dup) throw new AppError("هذه العلاقة موجودة مسبقًا", 409);

  const roleTaken = await db.parentChild.findUnique({
    where: { childId_parentRole: { childId, parentRole } },
  });
  if (roleTaken) {
    throw new AppError(
      parentRole === "FATHER"
        ? "لهذا الشخص أب مسجّل بالفعل"
        : "لهذا الشخص أم مسجّلة بالفعل",
      409,
    );
  }

  // إضافة parent->child يجب ألا تجعل الطفل سلفًا للأب
  if (await ancestryReaches(db, parentId, childId)) {
    throw new AppError(
      "لا يمكن إنشاء هذه العلاقة لأنها ستسبب دائرة في شجرة النسب",
      409,
    );
  }

  return db.parentChild.create({ data: { parentId, childId, parentRole } });
}

/** إضافة والد (موجود) لشخص. الدور يُشتق من جنس الوالد. */
/**
 * إضافة والد لشخص. مع setAsTreeParent=true يصبح هذا الوالد هو الأب الشجري
 * (يُستخدم لدمج فرع مستقل تحت أحد الأشخاص) فينتقل الشخص وذريّته تحته.
 */
/**
 * يزيل والدًا مسجَّلًا من نفس الدور (أب/أم) لهذا الطفل إن كان شخصًا مختلفًا،
 * ويُفرغ الأب الشجري إن كان يشير إليه — تمهيدًا لاستبدال الأب. يعيد معرّف الأب القديم.
 */
/** هل الشخص مرئي في الشجرة (جذر فرع أو لديه سلسلة treeParentId تصل لجذر)؟ */
async function isReachableInTree(db: Db, personId: string): Promise<boolean> {
  let cur: string | null = personId;
  const seen = new Set<string>();
  while (cur) {
    if (seen.has(cur)) return false;
    seen.add(cur);
    const p: { isBranchRoot: boolean; treeParentId: string | null } | null =
      await db.person.findUnique({
        where: { id: cur },
        select: { isBranchRoot: true, treeParentId: true },
      });
    if (!p) return false;
    if (p.isBranchRoot) return true;
    cur = p.treeParentId;
  }
  return false;
}

async function clearSameRoleParent(
  db: Db,
  childId: string,
  role: ParentRole,
  newParentId: string,
): Promise<string | null> {
  const existing = await db.parentChild.findUnique({
    where: { childId_parentRole: { childId, parentRole: role } },
  });
  if (!existing || existing.parentId === newParentId) return null;
  await db.person.updateMany({
    where: { id: childId, treeParentId: existing.parentId },
    data: { treeParentId: null, isBranchRoot: true },
  });
  await db.parentChild.delete({ where: { id: existing.id } });
  return existing.parentId;
}

export async function addParent(
  personId: string,
  parentId: string,
  opts: { setAsTreeParent?: boolean; replace?: boolean } = {},
) {
  return prisma.$transaction(async (tx) => {
    const parent = await getPerson(tx, parentId);
    await getPerson(tx, personId);
    const role = parentRoleFromGender(parent.gender);
    // استبدال: أزل الأب/الأم الحالي من نفس الدور قبل الربط بالجديد
    const oldParentId = opts.replace
      ? await clearSameRoleParent(tx, personId, role, parentId)
      : null;
    const link = await linkParentChild(tx, parentId, personId, role);
    if (oldParentId) await recomputeKunyaFor(oldParentId, tx);
    await recomputeKunyaFor(parentId, tx);
    if (opts.setAsTreeParent) {
      if (await treeChainReaches(tx, parentId, personId)) {
        throw new AppError(
          "لا يمكن ربط الفرع لأنه سيسبب دائرة في الشجرة",
          409,
        );
      }
      // تأكد أن الأب مرئي في الشجرة وإلا اجعله جذر فرع
      if (!(await isReachableInTree(tx, parentId))) {
        await tx.person.update({
          where: { id: parentId },
          data: { isBranchRoot: true },
        });
      }
      await tx.person.update({
        where: { id: personId },
        data: { treeParentId: parentId, isBranchRoot: false },
      });
    }
    return link;
  });
}

/** فك فرع: يجعل الشخص جذر فرع مستقل (بلا أب شجري) دون حذف ذريته. */
export async function detachBranch(personId: string) {
  return prisma.person.update({
    where: { id: personId },
    data: { treeParentId: null, isBranchRoot: true },
  });
}

/** إضافة طفل (موجود) لوالد. يمكن ضبطه كأب شجري للطفل. */
export async function addExistingChild(
  parentId: string,
  childId: string,
  opts: { setAsTreeParent?: boolean } = {},
) {
  return prisma.$transaction(async (tx) => {
    const parent = await getPerson(tx, parentId);
    const child = await getPerson(tx, childId);
    const role = parentRoleFromGender(parent.gender);
    const link = await linkParentChild(tx, parentId, childId, role);

    // نضبط الأب الشجري فقط إذا طُلب صراحة أو لم يكن للطفل أب شجري بعد
    const shouldSetTree =
      opts.setAsTreeParent === true ||
      (opts.setAsTreeParent === undefined && !child.treeParentId);
    if (shouldSetTree) {
      if (await treeChainReaches(tx, parentId, childId)) {
        throw new AppError(
          "لا يمكن جعل هذا الشخص أبًا شجريًا لأنه سيسبب دائرة",
          409,
        );
      }
      if (!(await isReachableInTree(tx, parentId))) {
        await tx.person.update({
          where: { id: parentId },
          data: { isBranchRoot: true },
        });
      }
      await tx.person.update({
        where: { id: childId },
        data: { treeParentId: parentId, isBranchRoot: false },
      });
    }
    await recomputeKunyaFor(parentId, tx);
    return link;
  });
}

/** إنشاء طفل جديد وربطه بالوالد داخل معاملة واحدة (تدفّق زر +). */
export async function createChildOf(
  parentId: string,
  input: PersonInput,
): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    const parent = await getPerson(tx, parentId);
    const role = parentRoleFromGender(parent.gender);
    const child = await createPerson(input, { treeParentId: parentId }, tx);
    await linkParentChild(tx, parentId, child.id, role);
    await recomputeKunyaFor(parentId, tx);
    return { id: child.id };
  });
}

/** إنشاء والد جديد وربطه بشخص موجود (لا يغيّر الأب الشجري للشخص). */
export async function createParentOf(
  childId: string,
  input: PersonInput,
  opts: { replace?: boolean } = {},
): Promise<{ id: string }> {
  return prisma.$transaction(async (tx) => {
    await getPerson(tx, childId);
    const parent = await createPerson(input, {}, tx);
    const role = parentRoleFromGender(parent.gender);
    const oldParentId = opts.replace
      ? await clearSameRoleParent(tx, childId, role, parent.id)
      : null;
    await linkParentChild(tx, parent.id, childId, role);
    if (oldParentId) await recomputeKunyaFor(oldParentId, tx);
    await recomputeKunyaFor(parent.id, tx);
    return { id: parent.id };
  });
}

/** الزوجة الوحيدة تصبح أمًا للأبناء المباشرين بلا أم؛ لا نستبدل نسبًا مسجلًا. */
async function assignSpouseAsMother(
  db: Db,
  a: Person,
  b: Person,
): Promise<SpouseMotherAssignment> {
  const result: SpouseMotherAssignment = {
    motherId: null, fatherId: null, motherName: null, fatherName: null, linkedChildren: [],
    preservedMothers: 0, skippedDates: 0, reason: "not-applicable",
  };
  if (a.gender === b.gender || a.isArchived || b.isArchived) return result;
  const father = a.gender === "MALE" ? a : b;
  const mother = a.gender === "FEMALE" ? a : b;
  result.motherId = mother.id;
  result.fatherId = father.id;
  result.motherName = mother.fullName;
  result.fatherName = father.fullName;

  // يشمل العلاقات الأخرى حتى لو كان الزوج مؤرشفًا/متوفى؛ لا نفترض أمومة الزوجة الأحدث.
  const otherSpouses = await db.spouseRelation.count({
    where: {
      OR: [
        { personAId: father.id, personBId: { not: mother.id } },
        { personBId: father.id, personAId: { not: mother.id } },
      ],
    },
  });
  if (otherSpouses > 0) {
    result.reason = "multiple-spouses";
    return result;
  }

  const children = await db.parentChild.findMany({
    where: { parentId: father.id, parentRole: "FATHER", child: { isArchived: false } },
    select: { child: { select: {
      id: true, fullName: true, birthDate: true,
      asChildLinks: { where: { parentRole: "MOTHER" }, select: { parentId: true } },
    } } },
  });
  result.reason = "completed";
  for (const { child } of children) {
    if (child.asChildLinks.length) {
      result.preservedMothers++;
      continue;
    }
    if (child.birthDate && (
      (mother.birthDate && mother.birthDate >= child.birthDate) ||
      (mother.deathDate && mother.deathDate < child.birthDate)
    )) {
      result.skippedDates++;
      continue;
    }
    // يتحقق من وحدانية الأم والدورات؛ أي فشل يعيد الزواج وكل روابط الأم في المعاملة.
    await linkParentChild(db, mother.id, child.id, "MOTHER");
    result.linkedChildren.push({ id: child.id, name: child.fullName });
  }
  if (result.linkedChildren.length) await recomputeKunyaFor(mother.id, db);
  // لا تغيير لـ treeParentId أو ترتيب العرض أو أي حقول أسماء.
  return result;
}

export async function addSpouse(aId: string, bId: string) {
  if (aId === bId) throw new AppError("لا يمكن ربط الشخص بنفسه", 400);
  const [personAId, personBId] = orderedPair(aId, bId);
  return prisma.$transaction(async (tx) => {
    const a = await getPerson(tx, aId);
    const b = await getPerson(tx, bId);
    const dup = await tx.spouseRelation.findUnique({
      where: { personAId_personBId: { personAId, personBId } },
    });
    if (dup) throw new AppError("هذه العلاقة موجودة مسبقًا", 409);
    const relation = await tx.spouseRelation.create({ data: { personAId, personBId } });
    const motherAssignment = await assignSpouseAsMother(tx, a, b);
    return { ...relation, motherAssignment };
  });
}

export async function createSpouseOf(personId: string, input: PersonInput) {
  return prisma.$transaction(async (tx) => {
    const person = await getPerson(tx, personId);
    const spouse = await createPerson(input, {}, tx);
    const [personAId, personBId] = orderedPair(personId, spouse.id);
    await tx.spouseRelation.create({ data: { personAId, personBId } });
    const motherAssignment = await assignSpouseAsMother(tx, person, spouse);
    return { id: spouse.id, motherAssignment };
  });
}

export async function addSibling(aId: string, bId: string) {
  if (aId === bId) throw new AppError("لا يمكن ربط الشخص بنفسه", 400);
  const [personAId, personBId] = orderedPair(aId, bId);
  return prisma.$transaction(async (tx) => {
    await getPerson(tx, aId);
    await getPerson(tx, bId);
    const dup = await tx.explicitSiblingRelation.findUnique({
      where: { personAId_personBId: { personAId, personBId } },
    });
    if (dup) throw new AppError("هذه العلاقة موجودة مسبقًا", 409);
    return tx.explicitSiblingRelation.create({ data: { personAId, personBId } });
  });
}

export async function createSiblingOf(personId: string, input: PersonInput) {
  return prisma.$transaction(async (tx) => {
    await getPerson(tx, personId);
    const sib = await createPerson(input, {}, tx);
    const [personAId, personBId] = orderedPair(personId, sib.id);
    await tx.explicitSiblingRelation.create({ data: { personAId, personBId } });
    return { id: sib.id };
  });
}

export type RelationshipKind = "parentchild" | "spouse" | "sibling";

export async function removeRelationship(kind: RelationshipKind, id: string) {
  if (kind === "parentchild") {
    const link = await prisma.parentChild.findUnique({ where: { id } });
    if (!link) throw new AppError("العلاقة غير موجودة", 404);
    return prisma.$transaction(async (tx) => {
      // إن كان هذا هو الأب الشجري، أزل الربط الشجري أيضًا
      await tx.person.updateMany({
        where: { id: link.childId, treeParentId: link.parentId },
        data: { treeParentId: null },
      });
      await tx.parentChild.delete({ where: { id } });
    });
  }
  if (kind === "spouse") {
    return prisma.spouseRelation.delete({ where: { id } }).catch(() => {
      throw new AppError("العلاقة غير موجودة", 404);
    });
  }
  return prisma.explicitSiblingRelation.delete({ where: { id } }).catch(() => {
    throw new AppError("العلاقة غير موجودة", 404);
  });
}
