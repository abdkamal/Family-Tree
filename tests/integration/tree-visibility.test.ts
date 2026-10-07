import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createPerson, personToInput, updatePerson } from "@/lib/people";
import { archivePerson, restorePerson } from "@/lib/archive";
import { bulkCreateChildren } from "@/lib/bulk";
import { hardDeletePerson } from "@/lib/delete";
import { approveImport } from "@/lib/import-service";
import {
  addParent,
  createChildOf,
  createParentOf,
  createSpouseOf,
  detachBranch,
  removeRelationship,
} from "@/lib/relations";
import { setRootPerson } from "@/lib/settings";
import { buildTree } from "@/lib/tree-service";
import { isReachableInTree } from "@/lib/tree-attach";
import { personCreateSchema, type PersonInput } from "@/lib/validation";
import { dbTestsAllowed } from "./guard";

const input = (overrides: Partial<PersonInput> = {}) =>
  personCreateSchema.parse({
    firstName: "اختبار",
    gender: "MALE",
    lifeStatus: "ALIVE",
    ...overrides,
  });

async function clean() {
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.importBatch.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.appSettings.updateMany({ data: { rootPersonId: null } });
  await prisma.person.deleteMany();
}

async function visibleIds() {
  const tree = await buildTree();
  return new Set(tree.nodes.map((n) => n.id));
}

/** كل شخص مقصود غير مؤرشف يجب أن يظهر في الشجرة المبنية. */
async function expectReachable(ids: string[]) {
  const visible = await visibleIds();
  for (const id of ids) expect(visible.has(id), id).toBe(true);
}

beforeEach(async (ctx) => {
  if (!dbTestsAllowed) ctx.skip();
  await clean();
});

afterAll(async () => {
  if (dbTestsAllowed) await clean();
  await prisma.$disconnect();
});

describe("families stay reachable in buildTree", () => {
  it("إعادة ربط أبناء الأب المحذوف بزوجته تُبقي العائلة ظاهرة", async () => {
    const father = await createPerson(input({ firstName: "أحمد", birthDate: "1960-01-01" }), { isBranchRoot: true });
    const son = await createChildOf(father.id, input({ firstName: "خالد", birthDate: "1990-01-01" }));
    const grandchild = await createChildOf(son.id, input({ firstName: "حفيد", birthDate: "2015-01-01" }));
    const wife = await createSpouseOf(father.id, input({ gender: "FEMALE", firstName: "فاطمة", birthDate: "1965-01-01" }));
    await hardDeletePerson(father.id, { reparentTo: wife.id });
    expect(await prisma.person.findUnique({ where: { id: father.id } })).toBeNull();
    await expectReachable([wife.id, son.id, grandchild.id]);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: son.id } })).treeParentId).toBe(wife.id);
  });

  it("إضافة ابن تحت زوجة خارج الشجرة ترقّيها ولا تخفي الأب", async () => {
    const father = await createPerson(input({ firstName: "سالم" }), { isBranchRoot: true });
    const wife = await createSpouseOf(father.id, input({ gender: "FEMALE", firstName: "مريم" }));
    expect(await isReachableInTree(prisma, wife.id)).toBe(false);
    const child = await createChildOf(wife.id, input({ gender: "FEMALE", firstName: "ليلى" }));
    await expectReachable([father.id, wife.id, child.id]);
  });

  it("الإضافة الدفعة تحت زوجة خارج الشجرة تُبقي الجميع ظاهرين", async () => {
    const father = await createPerson(input({ firstName: "حسن" }), { isBranchRoot: true });
    const wife = await createSpouseOf(father.id, input({ gender: "FEMALE", firstName: "سعاد" }));
    const { ids } = await bulkCreateChildren({
      parentId: wife.id,
      children: [input({ firstName: "يوسف" }), input({ gender: "FEMALE", firstName: "هدى" })],
    });
    await expectReachable([father.id, wife.id, ...ids]);
  });

  it("استيراد يربط ابنًا برجل خارج الشجرة يُظهر الاثنين", async () => {
    const anchor = await createPerson(input({ firstName: "مرساة" }), { isBranchRoot: true });
    const outsider = await createPerson(input({ firstName: "غريب", birthDate: "1970-01-01" }));
    expect(await isReachableInTree(prisma, outsider.id)).toBe(false);
    const user = await prisma.user.upsert({
      where: { username: "visibility-import-admin" },
      update: {},
      create: { username: "visibility-import-admin", passwordHash: "x", role: "ADMIN" },
    });
    const row = (over: Record<string, string>) => ({
      "الاسم": "", "الأب": "", "الجد": "", "اسم الأم": "", "العائلة": "جحجوح", "الجنس": "ذكر",
      "رقم الهوية": "", "تاريخ الميلاد": "", "الحالة": "حي", "الحي": "", ...over,
    });
    const result = await approveImport(user.id, "visibility.xlsx", [
      {
        rowNumber: 2,
        row: row({ "الاسم": "وليد", "الأب": "غريب", "تاريخ الميلاد": "2001-02-02" }),
        fatherRef: `person:${outsider.id}`,
      },
    ]);
    expect(result.linked).toBe(1);
    const child = await prisma.person.findFirstOrThrow({ where: { firstName: "وليد" } });
    await expectReachable([anchor.id, outsider.id, child.id]);
    expect(child.treeParentId).toBe(outsider.id);
  });

  it("تعيين الأم من منطق الجدول لا ينقل الابن تحتها", async () => {
    const father = await createPerson(input({ firstName: "كامل" }), { isBranchRoot: true });
    const child = await createChildOf(father.id, input({ firstName: "باسل" }));
    const mother = await createPerson(input({ gender: "FEMALE", firstName: "أمينة" }));
    // نفس قرار app/api/v1/people/[id]/parent: الأم لا تنقل شخصًا مرئيًا.
    const setAsTreeParent = !(await isReachableInTree(prisma, child.id));
    expect(setAsTreeParent).toBe(false);
    await addParent(child.id, mother.id, { replace: true, setAsTreeParent });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).treeParentId).toBe(father.id);
    const link = await prisma.parentChild.findUnique({
      where: { childId_parentRole: { childId: child.id, parentRole: "MOTHER" } },
    });
    expect(link?.parentId).toBe(mother.id);
    await expectReachable([father.id, child.id]);
  });

  it("فك رابط الأب يُبقي الابن جذر فرع ظاهرًا", async () => {
    const father = await createPerson(input({ firstName: "فارس" }), { isBranchRoot: true });
    const child = await createChildOf(father.id, input({ firstName: "ماجد" }));
    const link = await prisma.parentChild.findFirstOrThrow({
      where: { parentId: father.id, childId: child.id, parentRole: "FATHER" },
    });
    await removeRelationship("parentchild", link.id);
    await expectReachable([father.id, child.id]);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).isBranchRoot).toBe(true);
  });

  it("أرشفة الابن ثم الأب ثم استعادة الابن تُعيده ظاهرًا", async () => {
    const father = await createPerson(input({ firstName: "نادر" }), { isBranchRoot: true });
    const child = await createChildOf(father.id, input({ firstName: "لؤي" }));
    await archivePerson(child.id);
    await archivePerson(father.id);
    await restorePerson(child.id);
    await expectReachable([child.id]);
    const tree = await visibleIds();
    expect(tree.has(father.id)).toBe(false);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).isBranchRoot).toBe(true);
  });

  it("إنشاء أب فوق جذر فرع ثم إعادة ربطه به يُبقي الفرع ظاهرًا", async () => {
    const child = await createPerson(input({ firstName: "سامر" }), { isBranchRoot: true });
    const parent = await createParentOf(child.id, input({ firstName: "جد" }));
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).treeParentId).toBe(parent.id);
    await detachBranch(child.id);
    await addParent(child.id, parent.id, { setAsTreeParent: true });
    await expectReachable([parent.id, child.id]);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).treeParentId).toBe(parent.id);
  });

  it("تغيير الجذر الأساسي لا يخفي الفرع السابق", async () => {
    const first = await createPerson(input({ firstName: "أول" }), { isBranchRoot: true });
    const child = await createChildOf(first.id, input({ firstName: "فرع" }));
    const second = await createPerson(input({ firstName: "ثان" }), { isBranchRoot: true });
    await prisma.appSettings.upsert({
      where: { id: 1 },
      update: { rootPersonId: null },
      create: { id: 1, title: "اختبار الظهور" },
    });
    await setRootPerson(prisma, first.id);
    await setRootPerson(prisma, second.id);
    await expectReachable([first.id, child.id, second.id]);
    expect((await prisma.appSettings.findUniqueOrThrow({ where: { id: 1 } })).rootPersonId).toBe(second.id);
  });

  it("فك الفرع ثم إعادة ربطه بأبيه نفسه يحدّث الموضع", async () => {
    const father = await createPerson(input({ firstName: "الأب" }), { isBranchRoot: true });
    const child = await createChildOf(father.id, input({ firstName: "الابن" }));
    await detachBranch(child.id);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).treeParentId).toBeNull();
    await addParent(child.id, father.id, { setAsTreeParent: true });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).treeParentId).toBe(father.id);
    await expectReachable([father.id, child.id]);
  });

  it("رفض تغيير جنس من له أبناء يُبقي العائلة ظاهرة", async () => {
    const father = await createPerson(input({ firstName: "ثابت" }), { isBranchRoot: true });
    const child = await createChildOf(father.id, input({ firstName: "ولده" }));
    const current = await prisma.person.findUniqueOrThrow({ where: { id: father.id } });
    await expect(updatePerson(father.id, { ...personToInput(current), gender: "FEMALE" })).rejects.toThrow(/الجنس/);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: father.id } })).gender).toBe("MALE");
    await expectReachable([father.id, child.id]);
  });

  it("رفض الدائرة لا يغيّر من يظهر في الشجرة", async () => {
    const root = await createPerson(input({ firstName: "أصل" }), { isBranchRoot: true });
    const mid = await createChildOf(root.id, input({ firstName: "وسط" }));
    const leaf = await createChildOf(mid.id, input({ firstName: "طرف" }));
    await expect(addParent(root.id, leaf.id, { setAsTreeParent: true })).rejects.toThrow(/دائرة/);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: root.id } })).treeParentId).toBeNull();
    expect((await prisma.person.findUniqueOrThrow({ where: { id: mid.id } })).treeParentId).toBe(root.id);
    await expectReachable([root.id, mid.id, leaf.id]);
  });
});
