import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { bulkCreateChildren } from "@/lib/bulk";
import { createPerson, personPatchInput, personToInput, updatePerson } from "@/lib/people";
import { addSpouse, createChildOf } from "@/lib/relations";
import { householdSizesFor } from "@/lib/household";
import { orderedPair } from "@/lib/relationships";
import { personCreateSchema, type PersonInput } from "@/lib/validation";
import { dbTestsAllowed } from "./guard";

const input = (overrides: Partial<PersonInput> = {}) =>
  personCreateSchema.parse({ firstName: "حالة", gender: "MALE", lifeStatus: "ALIVE", ...overrides });

async function clean() {
  await prisma.editRequest.deleteMany();
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.person.deleteMany();
}

function backfillSql() {
  const sql = readFileSync("prisma/migrations/9d_marital_status/migration.sql", "utf8");
  return sql.slice(sql.indexOf("UPDATE "));
}

beforeEach(async (ctx) => {
  if (!dbTestsAllowed) ctx.skip();
  await clean();
});

afterAll(async () => {
  if (dbTestsAllowed) await clean();
  await prisma.$disconnect();
});

describe("الحالة الاجتماعية وحجم الأسرة", () => {
  it("ربط زوج يعلّم الطرفين متزوجين ما لم تُثبَّت الحالة", async () => {
    const husband = await createPerson(input({ firstName: "خالد" }), { isBranchRoot: true });
    const wife = await createPerson(input({ firstName: "سعاد", gender: "FEMALE" }));
    await addSpouse(husband.id, wife.id);
    const rows = await prisma.person.findMany({ where: { id: { in: [husband.id, wife.id] } } });
    expect(rows.map((row) => row.maritalStatus)).toEqual(["MARRIED", "MARRIED"]);
    expect(rows.every((row) => row.maritalStatusManual === false)).toBe(true);
  });

  it("إضافة ابن تعلّم الوالد ولا تستبدل حالة مثبتة يدويًا", async () => {
    const parent = await createPerson(input({ firstName: "سالم" }), { isBranchRoot: true });
    await createChildOf(parent.id, input({ firstName: "ياسر" }));
    expect((await prisma.person.findUniqueOrThrow({ where: { id: parent.id } })).maritalStatus).toBe("MARRIED");

    const fixed = await createPerson(input({ firstName: "هدى", gender: "FEMALE", maritalStatus: "DIVORCED" }));
    expect(fixed.maritalStatusManual).toBe(true);
    await createChildOf(fixed.id, input({ firstName: "ليلى", gender: "FEMALE" }));
    const again = await prisma.person.findUniqueOrThrow({ where: { id: fixed.id } });
    expect(again.maritalStatus).toBe("DIVORCED");
    expect(again.maritalStatusManual).toBe(true);
  });

  it("تعبئة الترحيل تعلّم من له زوج أو ابن وتترك المثبت والمنعزل", async () => {
    const alone = await createPerson(input({ firstName: "منفرد" }));
    const spouseA = await createPerson(input({ firstName: "زوج" }));
    const spouseB = await createPerson(input({ firstName: "زوجة", gender: "FEMALE" }));
    const parent = await createPerson(input({ firstName: "أب" }));
    const child = await createPerson(input({ firstName: "ابن" }));
    const divorced = await createPerson(input({ firstName: "مطلق", maritalStatus: "DIVORCED" }));
    const divorcedChild = await createPerson(input({ firstName: "حفيد" }));
    const [personAId, personBId] = orderedPair(spouseA.id, spouseB.id);
    await prisma.spouseRelation.create({ data: { personAId, personBId } });
    await prisma.parentChild.create({ data: { parentId: parent.id, childId: child.id, parentRole: "FATHER" } });
    await prisma.parentChild.create({ data: { parentId: divorced.id, childId: divorcedChild.id, parentRole: "FATHER" } });

    await prisma.$executeRawUnsafe(backfillSql());
    await prisma.$executeRawUnsafe(backfillSql());

    expect((await prisma.person.findUniqueOrThrow({ where: { id: alone.id } })).maritalStatus).toBeNull();
    expect((await prisma.person.findUniqueOrThrow({ where: { id: spouseA.id } })).maritalStatus).toBe("MARRIED");
    expect((await prisma.person.findUniqueOrThrow({ where: { id: spouseB.id } })).maritalStatus).toBe("MARRIED");
    expect((await prisma.person.findUniqueOrThrow({ where: { id: parent.id } })).maritalStatus).toBe("MARRIED");
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child.id } })).maritalStatus).toBeNull();
    const kept = await prisma.person.findUniqueOrThrow({ where: { id: divorced.id } });
    expect(kept.maritalStatus).toBe("DIVORCED");
    expect(kept.maritalStatusManual).toBe(true);
  });

  it("يحسب حجم الأسرة للأحياء فقط في استعلام واحد", async () => {
    const father = await createPerson(input({ firstName: "فهد" }), { isBranchRoot: true });
    const wife = await createPerson(input({ firstName: "منى", gender: "FEMALE", lifeStatus: "DECEASED", deathDate: "2020-01-01" }));
    await addSpouse(father.id, wife.id);
    await createChildOf(father.id, input({ firstName: "حي" }));
    await createChildOf(father.id, input({ firstName: "متوفى", lifeStatus: "DECEASED", deathDate: "2021-01-01" }));
    const size = (await householdSizesFor(prisma, [father.id])).get(father.id);
    expect(size).toEqual({ total: 2, self: 1, spouses: 0, children: 1 });
  });

  it("الإضافة الجماعية مع والد ثانٍ تعلّم الطرفين", async () => {
    const father = await createPerson(input({ firstName: "نادر" }), { isBranchRoot: true });
    const mother = await createPerson(input({ firstName: "نادية", gender: "FEMALE" }));
    await bulkCreateChildren({
      parentId: father.id,
      secondaryParentId: mother.id,
      children: [input({ firstName: "نور" })],
    });
    const dad = await prisma.person.findUniqueOrThrow({ where: { id: father.id } });
    const mom = await prisma.person.findUniqueOrThrow({ where: { id: mother.id } });
    const child = await prisma.person.findFirstOrThrow({ where: { firstName: "نور" } });
    expect(dad.maritalStatus).toBe("MARRIED");
    expect(dad.maritalStatusManual).toBe(false);
    expect(mom.maritalStatus).toBe("MARRIED");
    expect(mom.maritalStatusManual).toBe(false);
    expect(child.maritalStatus).toBeNull();
    expect(child.maritalStatusManual).toBe(false);
  });

  it("تعديل حقل آخر لا يثبّت الحالة، والقيمة الصريحة تثبّتها ولو طابقت", async () => {
    const person = await createPerson(input({ firstName: "ماجد", phone: "0591000000" }), { isBranchRoot: true });
    const current = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    const omitted = { ...personToInput(current), phone: "0591000001" };
    delete omitted.maritalStatus;
    await updatePerson(person.id, personCreateSchema.parse(omitted));
    let saved = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(saved.phone).toBe("0591000001");
    expect(saved.maritalStatus).toBeNull();
    expect(saved.maritalStatusManual).toBe(false);

    const patched = personPatchInput(saved, { partial: true, city: "غزة" });
    await updatePerson(person.id, personCreateSchema.parse(patched));
    saved = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(saved.city).toBe("غزة");
    expect(saved.maritalStatus).toBeNull();
    expect(saved.maritalStatusManual).toBe(false);

    await updatePerson(person.id, personCreateSchema.parse(personPatchInput(saved, { maritalStatus: null })));
    saved = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(saved.maritalStatus).toBeNull();
    expect(saved.maritalStatusManual).toBe(true);

    await prisma.person.update({ where: { id: person.id }, data: { maritalStatus: "MARRIED", maritalStatusManual: false } });
    const again = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    await updatePerson(person.id, personCreateSchema.parse(personPatchInput(again, { maritalStatus: "MARRIED" })));
    saved = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(saved.maritalStatus).toBe("MARRIED");
    expect(saved.maritalStatusManual).toBe(true);
  });
});
