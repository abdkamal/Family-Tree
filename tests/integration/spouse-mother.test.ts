import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { createPerson } from "@/lib/people";
import { addParent, addSpouse, createChildOf, createSpouseOf } from "@/lib/relations";
import { personCreateSchema, type PersonInput } from "@/lib/validation";

// هذه الاختبارات تكتب بيانات اصطناعية فقط في قاعدة محلية محددة، ولا تعمل على أي URL آخر.
const allowed = process.env.RUN_SPOUSE_MOTHER_TESTS === "1" &&
  process.env.DATABASE_URL === "postgresql://family_spouse_test@127.0.0.1:55449/family_spouse_test?schema=public";
const input = (overrides: Partial<PersonInput> = {}) => personCreateSchema.parse({
  firstName: "اختبار", gender: "MALE", lifeStatus: "ALIVE", ...overrides,
});
const motherOf = (id: string) => prisma.parentChild.findUnique({
  where: { childId_parentRole: { childId: id, parentRole: "MOTHER" } },
});
async function clearFixtures() {
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.appSettings.updateMany({ data: { rootPersonId: null } });
  await prisma.person.deleteMany();
}

describe.skipIf(!allowed)("wife becomes mother of existing direct children", () => {
  beforeEach(clearFixtures);
  afterAll(async () => { await clearFixtures(); await prisma.$disconnect(); });

  it("links sons and daughters, updates automatic kunya and preserves the paternal tree", async () => {
    const dad = await createPerson(input({ firstName: "أحمد" }), { isBranchRoot: true });
    const son = await createChildOf(dad.id, input({ firstName: "خالد", birthDate: "2000-01-01" }));
    const daughter = await createChildOf(dad.id, input({ gender: "FEMALE", firstName: "مريم" }));
    const grandchild = await createChildOf(son.id, input({ firstName: "حفيد" }));
    const wife = await createPerson(input({ gender: "FEMALE", firstName: "أمينة", birthDate: "1970-01-01" }));
    const before = await prisma.person.findMany({ where: { id: { in: [son.id, daughter.id] } } });
    const result = await addSpouse(dad.id, wife.id);
    expect(result.motherAssignment.linkedChildren.map(c => c.id).sort()).toEqual([son.id, daughter.id].sort());
    expect((await motherOf(son.id))?.parentId).toBe(wife.id);
    expect((await motherOf(daughter.id))?.parentId).toBe(wife.id);
    expect(await motherOf(grandchild.id)).toBeNull();
    expect((await prisma.person.findUniqueOrThrow({ where: { id: wife.id } })).kunya).toBe("أم خالد");
    expect(await prisma.person.findMany({ where: { id: { in: [son.id, daughter.id] } } })).toEqual(before);
  });

  it("works when adding the existing husband from the wife's record", async () => {
    const dad = await createPerson(input());
    const child = await createChildOf(dad.id, input());
    const wife = await createPerson(input({ gender: "FEMALE" }));
    await addSpouse(wife.id, dad.id);
    expect((await motherOf(child.id))?.parentId).toBe(wife.id);
  });

  it("new-wife flow links existing children in the same transaction", async () => {
    const dad = await createPerson(input());
    const child = await createChildOf(dad.id, input());
    const result = await createSpouseOf(dad.id, input({ gender: "FEMALE", firstName: "فاطمة" }));
    expect((await motherOf(child.id))?.parentId).toBe(result.id);
    expect(result.motherAssignment.linkedChildren).toHaveLength(1);
  });

  it("keeps mothers already recorded, whether the same wife or another woman", async () => {
    const dad = await createPerson(input());
    const wife = await createPerson(input({ gender: "FEMALE" }));
    const otherMother = await createPerson(input({ gender: "FEMALE" }));
    const a = await createChildOf(dad.id, input());
    const b = await createChildOf(dad.id, input());
    const c = await createChildOf(dad.id, input());
    await addParent(a.id, wife.id);
    await addParent(b.id, otherMother.id);
    const linksBefore = [await motherOf(a.id), await motherOf(b.id)];
    const result = await addSpouse(dad.id, wife.id);
    expect(result.motherAssignment.preservedMothers).toBe(2);
    expect([await motherOf(a.id), await motherOf(b.id)]).toEqual(linksBefore);
    expect((await motherOf(c.id))?.parentId).toBe(wife.id);
  });

  it("does not guess motherhood when another spouse exists", async () => {
    const dad = await createPerson(input());
    const firstWife = await createPerson(input({ gender: "FEMALE" }));
    await addSpouse(dad.id, firstWife.id);
    const child = await createChildOf(dad.id, input());
    const result = await createSpouseOf(dad.id, input({ gender: "FEMALE" }));
    expect(result.motherAssignment.reason).toBe("multiple-spouses");
    expect(result.motherAssignment.linkedChildren).toEqual([]);
    expect(await motherOf(child.id)).toBeNull();
    expect(await prisma.spouseRelation.count()).toBe(2);
  });

  it("leaves archived children and manually chosen kunya untouched", async () => {
    const dad = await createPerson(input());
    const child = await createChildOf(dad.id, input());
    await prisma.person.update({ where: { id: child.id }, data: { isArchived: true, archivedAt: new Date() } });
    await createChildOf(dad.id, input({ firstName: "ابن" }));
    const wife = await createPerson(input({ gender: "FEMALE", kunyaMode: "MANUAL", kunya: "أم ياسر" }));
    const result = await addSpouse(dad.id, wife.id);
    expect(result.motherAssignment.linkedChildren).toHaveLength(1);
    expect(await motherOf(child.id)).toBeNull();
    expect((await prisma.person.findUniqueOrThrow({ where: { id: wife.id } })).kunya).toBe("أم ياسر");
  });

  it("does not create an impossible birth/death chronology and reports skipped children", async () => {
    const dad = await createPerson(input());
    const older = await createChildOf(dad.id, input({ birthDate: "1950-01-01" }));
    const afterDeath = await createChildOf(dad.id, input({ birthDate: "2001-01-01" }));
    const valid = await createChildOf(dad.id, input({ birthDate: "1990-01-01" }));
    const wife = await createPerson(input({ gender: "FEMALE", birthDate: "1960-01-01", lifeStatus: "DECEASED", deathDate: "2000-01-01" }));
    const result = await addSpouse(dad.id, wife.id);
    expect(result.motherAssignment.skippedDates).toBe(2);
    expect(await motherOf(older.id)).toBeNull();
    expect(await motherOf(afterDeath.id)).toBeNull();
    expect((await motherOf(valid.id))?.parentId).toBe(wife.id);
  });

  it("rolls back the marriage and all new mother links on an ancestry cycle", async () => {
    const dad = await createPerson(input());
    const child = await createChildOf(dad.id, input());
    const wife = await createPerson(input({ gender: "FEMALE" }));
    await addParent(wife.id, child.id);
    const count = await prisma.parentChild.count();
    await expect(addSpouse(dad.id, wife.id)).rejects.toThrow(/دائرة/);
    expect(await prisma.spouseRelation.count()).toBe(0);
    expect(await prisma.parentChild.count()).toBe(count);
    expect(await motherOf(child.id)).toBeNull();
  });

  it("duplicate marriage requests never duplicate mother relationships", async () => {
    const dad = await createPerson(input());
    await createChildOf(dad.id, input());
    const wife = await createPerson(input({ gender: "FEMALE" }));
    await addSpouse(dad.id, wife.id);
    await expect(addSpouse(wife.id, dad.id)).rejects.toThrow(/موجودة/);
    expect(await prisma.parentChild.count({ where: { parentId: wife.id, parentRole: "MOTHER" } })).toBe(1);
  });
});
