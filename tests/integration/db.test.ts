import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { createPerson } from "@/lib/people";
import {
  addParent,
  addExistingChild,
  createChildOf,
  addSpouse,
  addSibling,
} from "@/lib/relations";
import { archivePerson, restorePerson } from "@/lib/archive";

async function clean() {
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.session.deleteMany();
  // اضبط الجذر إلى null قبل حذف الأشخاص
  await prisma.appSettings.updateMany({ data: { rootPersonId: null } });
  await prisma.person.deleteMany();
}

const base = (over: Partial<Parameters<typeof createPerson>[0]> = {}) => ({
  firstName: "شخص",
  fatherName: null,
  grandfatherName: null,
  familyName: null,
  gender: "MALE" as const,
  lifeStatus: "ALIVE" as const,
  nationalId: null,
  birthDate: null,
  deathDate: null,
  phone: null,
  residence: null,
  notes: null,
  ...over,
});

beforeEach(async () => {
  await clean();
});
afterAll(async () => {
  await clean();
  await prisma.$disconnect();
});

describe("Person + constraints", () => {
  it("يولّد UUID كمفتاح", async () => {
    const p = await createPerson(base({ firstName: "جد" }));
    expect(p.id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("رقم الهوية فريد عند وجوده", async () => {
    await createPerson(base({ firstName: "أ", nationalId: "111" }));
    await expect(
      createPerson(base({ firstName: "ب", nationalId: "111" })),
    ).rejects.toThrow(/مستخدم/);
  });

  it("يسمح بعدة أشخاص بلا رقم هوية", async () => {
    await createPerson(base({ firstName: "أ", nationalId: null }));
    await createPerson(base({ firstName: "ب", nationalId: null }));
    const c = await prisma.person.count();
    expect(c).toBe(2);
  });
});

describe("Parent/Child constraints", () => {
  it("يمنع العلاقة المكرّرة", async () => {
    const dad = await createPerson(base({ firstName: "أب" }));
    const son = await createPerson(base({ firstName: "ابن" }));
    await addExistingChild(dad.id, son.id);
    await expect(addExistingChild(dad.id, son.id)).rejects.toThrow(/موجودة/);
  });

  it("يمنع ربط الشخص بنفسه", async () => {
    const p = await createPerson(base({ firstName: "أ" }));
    await expect(addParent(p.id, p.id)).rejects.toThrow(/بنفسه/);
  });

  it("أب واحد كحد أقصى", async () => {
    const son = await createPerson(base({ firstName: "ابن" }));
    const dad1 = await createPerson(base({ firstName: "أب1", gender: "MALE" }));
    const dad2 = await createPerson(base({ firstName: "أب2", gender: "MALE" }));
    await addParent(son.id, dad1.id);
    await expect(addParent(son.id, dad2.id)).rejects.toThrow(/أب/);
  });

  it("أم واحدة كحد أقصى", async () => {
    const son = await createPerson(base({ firstName: "ابن" }));
    const mom1 = await createPerson(base({ firstName: "أم1", gender: "FEMALE" }));
    const mom2 = await createPerson(base({ firstName: "أم2", gender: "FEMALE" }));
    await addParent(son.id, mom1.id);
    await expect(addParent(son.id, mom2.id)).rejects.toThrow(/أم/);
  });

  it("يمنع دائرة النسب", async () => {
    const grand = await createPerson(base({ firstName: "جد" }));
    const dad = await createPerson(base({ firstName: "أب" }));
    await addExistingChild(grand.id, dad.id);
    const me = await createPerson(base({ firstName: "أنا" }));
    await addExistingChild(dad.id, me.id);
    // محاولة جعل "أنا" والدًا لـ "جد" => دائرة
    await expect(addExistingChild(me.id, grand.id)).rejects.toThrow(/دائرة/);
  });
});

describe("Spouse & Sibling", () => {
  it("يمنع تكرار الزوج", async () => {
    const a = await createPerson(base({ firstName: "أ", gender: "MALE" }));
    const b = await createPerson(base({ firstName: "ب", gender: "FEMALE" }));
    await addSpouse(a.id, b.id);
    await expect(addSpouse(b.id, a.id)).rejects.toThrow(/موجودة/);
  });

  it("يمنع الزواج من النفس", async () => {
    const a = await createPerson(base({ firstName: "أ" }));
    await expect(addSpouse(a.id, a.id)).rejects.toThrow(/بنفسه/);
  });

  it("يمنع تكرار الأخ الصريح", async () => {
    const a = await createPerson(base({ firstName: "أ" }));
    const b = await createPerson(base({ firstName: "ب" }));
    await addSibling(a.id, b.id);
    await expect(addSibling(b.id, a.id)).rejects.toThrow(/موجودة/);
  });
});

describe("Transactions & tree parent", () => {
  it("createChildOf يضبط الأب الشجري ويُنشئ العلاقة", async () => {
    const dad = await createPerson(base({ firstName: "أب" }));
    const { id } = await createChildOf(dad.id, base({ firstName: "ابن" }));
    const child = await prisma.person.findUnique({ where: { id } });
    expect(child?.treeParentId).toBe(dad.id);
    const link = await prisma.parentChild.findFirst({
      where: { parentId: dad.id, childId: id },
    });
    expect(link).not.toBeNull();
  });

  it("يتراجع عند فشل رقم هوية مكرّر داخل معاملة", async () => {
    const dad = await createPerson(base({ firstName: "أب" }));
    await createPerson(base({ firstName: "موجود", nationalId: "999" }));
    const before = await prisma.person.count();
    await expect(
      createChildOf(dad.id, base({ firstName: "ابن", nationalId: "999" })),
    ).rejects.toThrow();
    const after = await prisma.person.count();
    expect(after).toBe(before); // لم يُنشأ شيء
  });
});

describe("Structured names", () => {
  it("يشتقّ الاسم الكامل من الأجزاء ويخزّنه", async () => {
    const p = await createPerson(
      base({
        firstName: "محمد",
        fatherName: "أحمد",
        grandfatherName: "مصطفى",
        familyName: "أبو عقول",
      }),
    );
    const row = await prisma.person.findUnique({ where: { id: p.id } });
    expect(row?.fullName).toBe("محمد أحمد مصطفى أبو عقول");
    expect(row?.firstName).toBe("محمد");
    expect(row?.familyName).toBe("أبو عقول");
  });

  it("يتجاهل الأجزاء الفارغة في الاسم المشتق", async () => {
    const p = await createPerson(
      base({ firstName: "مصطفى", familyName: "أبو عقول" }),
    );
    const row = await prisma.person.findUnique({ where: { id: p.id } });
    expect(row?.fullName).toBe("مصطفى أبو عقول");
  });
});

describe("Archive", () => {
  it("يمنع أرشفة من له أبناء ظاهرون ثم يسمح بعد إزالتهم", async () => {
    const dad = await createPerson(base({ firstName: "أب" }));
    const { id: childId } = await createChildOf(dad.id, base({ firstName: "ابن" }));
    await expect(archivePerson(dad.id)).rejects.toThrow(/أبناء/);
    // أرشفة الابن أولًا (لا أبناء له)
    await archivePerson(childId);
    const c = await prisma.person.findUnique({ where: { id: childId } });
    expect(c?.isArchived).toBe(true);
    await restorePerson(childId);
    const r = await prisma.person.findUnique({ where: { id: childId } });
    expect(r?.isArchived).toBe(false);
  });
});
