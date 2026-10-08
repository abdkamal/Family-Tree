import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/db";
import { createPerson } from "@/lib/people";
import {
  addParent,
  addExistingChild,
  createChildOf,
  addSpouse,
  addSibling,
  detachBranch,
} from "@/lib/relations";
import { archivePerson, restorePerson } from "@/lib/archive";
import { buildTree } from "@/lib/tree-service";
import { bulkCreateChildren } from "@/lib/bulk";
import { hardDeletePerson } from "@/lib/delete";
import { searchPeople } from "@/lib/search";
import { dbTestsAllowed as allowed } from "./guard";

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
  motherName: null,
  familyName: null,
  gender: "MALE" as const,
  lifeStatus: "ALIVE" as const,
  nationalId: null,
  birthDate: null,
  deathDate: null,
  phone: null,
  residence: null,
  country: null,
  districtRegion: null,
  governorate: null,
  city: null,
  neighborhood: null,
  kunya: null,
  kunyaMode: "AUTO" as const,
  notes: null,
  ...over,
});

// هذه الاختبارات تمسح كل الأشخاص والعلاقات: الحارس المشترك يرفض أي قاعدة ليست اختبارًا.
beforeEach(async (ctx) => {
  if (!allowed) ctx.skip();
  await clean();
});
afterAll(async () => {
  if (allowed) await clean();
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

describe("Comprehensive search", () => {
  it("يبحث في الملاحظات والمهارات والتخصص", async () => {
    const person = await createPerson(base({
      firstName: "محمود",
      notes: "متطوع في لجنة الإصلاح",
      skills: "النجارة، إدارة المشاريع",
      universitySpecialization: "الهندسة المدنية",
      whatsapp: "+970 59 123 4567",
    }));

    for (const query of ["لجنة الإصلاح", "النجارة", "الهندسة المدنية"]) {
      const results = await searchPeople(query, "VIEWER");
      expect(results.map((result) => result.id)).toContain(person.id);
    }
    const whatsappResults = await searchPeople("970591234567", "ADMIN");
    expect(whatsappResults.map((result) => result.id)).toContain(person.id);
  });

  it("يطابق الاسم المركب مع اختلاف الهمزات والمسافات", async () => {
    const person = await createPerson(base({ firstName: "عبد الله", fatherName: "إبراهيم" }));
    const results = await searchPeople("عبدالله ابراهيم", "VIEWER");
    expect(results.map((result) => result.id)).toContain(person.id);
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

  it("استبدال الأب: replace يزيل الأب القديم ويربط الجديد ويحدّث الأب الشجري", async () => {
    const son = await createPerson(base({ firstName: "ابن" }));
    const dad1 = await createPerson(base({ firstName: "أب1", gender: "MALE" }));
    const dad2 = await createPerson(base({ firstName: "أب2", gender: "MALE" }));
    // ربط أولي بالأب الخاطئ + جعله الأب الشجري
    await addParent(son.id, dad1.id, { setAsTreeParent: true });
    // "فك من الشجرة" يعزل العرض فقط ويُبقي علاقة الأب — المحاكاة:
    await prisma.person.update({
      where: { id: son.id },
      data: { treeParentId: null, isBranchRoot: true },
    });
    // استبدال الأب بالصحيح يجب أن ينجح رغم وجود أب مسجّل
    await addParent(son.id, dad2.id, { setAsTreeParent: true, replace: true });

    const fatherLinks = await prisma.parentChild.findMany({
      where: { childId: son.id, parentRole: "FATHER" },
    });
    expect(fatherLinks).toHaveLength(1);
    expect(fatherLinks[0]!.parentId).toBe(dad2.id);
    const fresh = await prisma.person.findUnique({ where: { id: son.id } });
    expect(fresh!.treeParentId).toBe(dad2.id);
    expect(fresh!.isBranchRoot).toBe(false);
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

describe("Multiple roots (forest)", () => {
  it("يسمح بعدة جذور فروع ويعرضها في الغابة", async () => {
    const a = await createPerson(base({ firstName: "مصطفى" }), { isBranchRoot: true });
    await createChildOf(a.id, base({ firstName: "أحمد" }));
    const b = await createPerson(base({ firstName: "محمود" }), { isBranchRoot: true });
    await createChildOf(b.id, base({ firstName: "خالد" }));

    const tree = await buildTree();
    const rootIds = tree.roots.map((r) => r.id).sort();
    expect(rootIds).toEqual([a.id, b.id].sort());
    // الغابة تشمل الجذرين وأبناءهما (4 عقد) بلا حواف بين الجذرين
    expect(tree.nodes.length).toBe(4);
  });

  it("الأزواج (بلا جذر فرع) لا يظهرون في الشجرة", async () => {
    const a = await createPerson(base({ firstName: "زوج", gender: "MALE" }), {
      isBranchRoot: true,
    });
    // زوجة: تُنشأ بلا isBranchRoot عبر createPerson العادي + علاقة زواج
    const w = await createPerson(base({ firstName: "زوجة", gender: "FEMALE" }));
    await addSpouse(a.id, w.id);
    const tree = await buildTree();
    expect(tree.nodes.some((n) => n.id === w.id)).toBe(false);
    expect(tree.nodes.some((n) => n.id === a.id)).toBe(true);
  });
});

describe("Merge & detach branches", () => {
  it("دمج فرع تحت شخص ينقل الجذر ويُلغي استقلاله", async () => {
    const main = await createPerson(base({ firstName: "محمد" }), { isBranchRoot: true });
    const branch = await createPerson(base({ firstName: "محمود" }), {
      isBranchRoot: true,
    });
    await createChildOf(branch.id, base({ firstName: "خالد" }));
    // اربط محمود كابن لمحمد مع جعله أبًا شجريًا
    await addParent(branch.id, main.id, { setAsTreeParent: true });
    const row = await prisma.person.findUnique({ where: { id: branch.id } });
    expect(row?.treeParentId).toBe(main.id);
    expect(row?.isBranchRoot).toBe(false);
    // ذرية محمود بقيت
    const tree = await buildTree();
    expect(tree.nodes.some((n) => n.fullName.includes("خالد"))).toBe(true);
  });

  it("فك الفرع يجعله جذرًا مستقلًا دون حذف ذريته", async () => {
    const dad = await createPerson(base({ firstName: "أب" }), { isBranchRoot: true });
    const { id: sonId } = await createChildOf(dad.id, base({ firstName: "ابن" }));
    await createChildOf(sonId, base({ firstName: "حفيد" }));
    await detachBranch(sonId);
    const row = await prisma.person.findUnique({ where: { id: sonId } });
    expect(row?.treeParentId).toBeNull();
    expect(row?.isBranchRoot).toBe(true);
    const grand = await prisma.person.findFirst({ where: { firstName: "حفيد" } });
    expect(grand?.treeParentId).toBe(sonId); // الذرية سليمة
  });
});

describe("Bulk children", () => {
  it("ينشئ عدة أبناء بمعاملة واحدة مع وراثة الاسم", async () => {
    const dad = await createPerson(
      base({ firstName: "أحمد", fatherName: "مصطفى", familyName: "أبو عقول" }),
      { isBranchRoot: true },
    );
    const { ids } = await bulkCreateChildren({
      parentId: dad.id,
      shared: { fatherName: "أحمد", grandfatherName: "مصطفى", familyName: "أبو عقول" },
      children: [
        base({ firstName: "محمد" }),
        base({ firstName: "فاطمة", gender: "FEMALE" }),
      ],
    });
    expect(ids.length).toBe(2);
    const moh = await prisma.person.findFirst({ where: { firstName: "محمد" } });
    expect(moh?.fullName).toBe("محمد أحمد مصطفى أبو عقول");
    expect(moh?.treeParentId).toBe(dad.id);
    const link = await prisma.parentChild.findFirst({
      where: { parentId: dad.id, childId: moh!.id },
    });
    expect(link).not.toBeNull();
  });

  it("يتراجع عن الدفعة كاملة عند رقم هوية مكرّر", async () => {
    const dad = await createPerson(base({ firstName: "أب" }), { isBranchRoot: true });
    await createPerson(base({ firstName: "موجود", nationalId: "555" }));
    const before = await prisma.person.count();
    await expect(
      bulkCreateChildren({
        parentId: dad.id,
        children: [
          base({ firstName: "أول" }),
          base({ firstName: "ثاني", nationalId: "555" }),
          base({ firstName: "ثالث" }),
        ],
      }),
    ).rejects.toThrow();
    const after = await prisma.person.count();
    expect(after).toBe(before); // لم يُنشأ أي طفل
  });

  it("يمنع رقم هوية مكرّر داخل نفس الدفعة", async () => {
    const dad = await createPerson(base({ firstName: "أب" }), { isBranchRoot: true });
    await expect(
      bulkCreateChildren({
        parentId: dad.id,
        children: [
          base({ firstName: "أ", nationalId: "777" }),
          base({ firstName: "ب", nationalId: "777" }),
        ],
      }),
    ).rejects.toThrow(/مكرّر/);
  });
});

describe("Hard delete", () => {
  it("حذف شخص لا يحذف أقاربه، ويعيد ربط أبنائه كجذور مستقلة", async () => {
    const dad = await createPerson(base({ firstName: "والد" }), { isBranchRoot: true });
    const { id: c1 } = await createChildOf(dad.id, base({ firstName: "ابن1" }));
    const { id: c2 } = await createChildOf(dad.id, base({ firstName: "ابن2" }));
    await hardDeletePerson(dad.id, {});
    // الأب حُذف، الأبناء بقوا وأصبحوا جذورًا مستقلة
    expect(await prisma.person.findUnique({ where: { id: dad.id } })).toBeNull();
    const r1 = await prisma.person.findUnique({ where: { id: c1 } });
    const r2 = await prisma.person.findUnique({ where: { id: c2 } });
    expect(r1?.treeParentId).toBeNull();
    expect(r1?.isBranchRoot).toBe(true);
    expect(r2?.isBranchRoot).toBe(true);
  });

  it("حذف الزوجة يبقي الزوج والأبناء", async () => {
    const husband = await createPerson(base({ firstName: "زوج" }), { isBranchRoot: true });
    const wife = await createPerson(base({ firstName: "زوجة", gender: "FEMALE" }));
    await addSpouse(husband.id, wife.id);
    await createChildOf(husband.id, base({ firstName: "ابن" }));
    await hardDeletePerson(wife.id, {});
    expect(await prisma.person.findUnique({ where: { id: wife.id } })).toBeNull();
    expect(await prisma.person.findUnique({ where: { id: husband.id } })).not.toBeNull();
    expect(await prisma.person.findFirst({ where: { firstName: "ابن" } })).not.toBeNull();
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

describe("Excel import approval", () => {
  async function importAdmin() {
    const { approveImport } = await import("@/lib/import-service");
    const user = await prisma.user.upsert({
      where: { username: "import-test-admin" },
      update: {},
      create: { username: "import-test-admin", passwordHash: "x", role: "ADMIN" },
    });
    return { approveImport, userId: user.id };
  }
  const row = (over: Record<string, string>) => ({
    "الاسم": "", "الأب": "", "الجد": "", "اسم الأم": "", "العائلة": "جحجوح", "الجنس": "ذكر",
    "رقم الهوية": "", "تاريخ الميلاد": "", "الحالة": "حي", "الحي": "", ...over,
  });

  it("ينشئ الأب والابن ويربطهما في الشجرة، ويرفض الصف الخاطئ بسبب واضح دون إفشال البقية", async () => {
    const { approveImport, userId } = await importAdmin();
    const result = await approveImport(userId, "t.xlsx", [
      { rowNumber: 2, row: row({ "الاسم": "محمود", "الأب": "علان", "الجد": "سالم", "تاريخ الميلاد": "1950-01-01", "الحالة": "متوفي" }) },
      { rowNumber: 3, row: row({ "الاسم": "أحمد", "الأب": "محمود", "الجد": "علان", "اسم الأم": "آمنة", "تاريخ الميلاد": "1980-05-01" }), fatherRef: "row:2" },
      { rowNumber: 4, row: row({ "الاسم": "خطأ", "الجنس": "" }) },
    ]);
    expect(result.created).toBe(2);
    expect(result.linked).toBe(1);
    expect(result.conflicts).toBe(1);
    expect(result.errors[0]).toMatchObject({ row: 4 });
    expect(result.errors[0]!.message).toContain("الجنس");

    const father = await prisma.person.findFirstOrThrow({ where: { firstName: "محمود" } });
    const son = await prisma.person.findFirstOrThrow({ where: { firstName: "أحمد" } });
    expect(father.lifeStatus).toBe("DECEASED");
    expect(son.motherName).toBe("آمنة");
    expect(son.treeParentId).toBe(father.id);
    expect(son.isBranchRoot).toBe(false);
    const link = await prisma.parentChild.findFirst({ where: { parentId: father.id, childId: son.id, parentRole: "FATHER" } });
    expect(link).not.toBeNull();
    expect(father.maritalStatus).toBe("MARRIED");
    expect(father.maritalStatusManual).toBe(false);
    expect(son.maritalStatus).toBeNull();
    expect(son.maritalStatusManual).toBe(false);
  });

  it("تحديث شخص موجود لا يمحو حقولًا غير واردة في الملف", async () => {
    const { approveImport, userId } = await importAdmin();
    const existing = await createPerson(base({ firstName: "سالم", nationalId: "123456789", notes: "ملاحظة قديمة", educationLevel: "BACHELOR" }));
    await approveImport(userId, "t.xlsx", [{
      rowNumber: 2,
      existingId: existing.id,
      row: row({ "الاسم": "سالم", "رقم الهوية": "123456789", "الحي": "الرمال" }),
      approvedFields: { neighborhood: true },
    }]);
    const after = await prisma.person.findUniqueOrThrow({ where: { id: existing.id } });
    expect(after.neighborhood).toBe("الرمال");
    expect(after.notes).toBe("ملاحظة قديمة");
    expect(after.educationLevel).toBe("BACHELOR");
    expect(after.maritalStatus).toBeNull();
    expect(after.maritalStatusManual).toBe(false);
  });

  it("قيمة الحالة المكتوبة في الملف تُثبَّت يدويًا", async () => {
    const { approveImport, userId } = await importAdmin();
    const existing = await createPerson(base({ firstName: "فارس", nationalId: "321321321" }));
    await approveImport(userId, "t.xlsx", [{
      rowNumber: 2,
      existingId: existing.id,
      row: row({ "الاسم": "فارس", "رقم الهوية": "321321321", "الحالة الاجتماعية": "متزوج" }),
      approvedFields: { maritalStatus: true },
    }]);
    const written = await prisma.person.findUniqueOrThrow({ where: { id: existing.id } });
    expect(written.maritalStatus).toBe("MARRIED");
    expect(written.maritalStatusManual).toBe(true);
  });
});
