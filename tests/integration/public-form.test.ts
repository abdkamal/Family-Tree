import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/api";
import { createPerson, personToInput, updatePerson } from "@/lib/people";
import { addParent } from "@/lib/relations";
import { buildTree } from "@/lib/tree-service";
import { getSettings } from "@/lib/settings";
import { personCreateSchema, type PersonInput } from "@/lib/validation";
import {
  getEditRequestDetail,
  resetPublicFormLimits,
  reviewEditRequest,
  submitEditRequest,
  verifyIdentity,
} from "@/lib/public-form";
import { dbTestsAllowed } from "./guard";

const input = (overrides: Partial<PersonInput> = {}) =>
  personCreateSchema.parse({ firstName: "نموذج", gender: "MALE", lifeStatus: "ALIVE", ...overrides });

async function clean() {
  await prisma.editRequest.deleteMany();
  await prisma.publicFormSession.deleteMany();
  await prisma.parentChild.deleteMany();
  await prisma.spouseRelation.deleteMany();
  await prisma.explicitSiblingRelation.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.appSettings.updateMany({ data: { rootPersonId: null, publicFormEnabled: true, publicFormMessage: null } });
  await prisma.person.deleteMany();
  resetPublicFormLimits();
}

async function reviewer() {
  return prisma.user.upsert({
    where: { username: "form-reviewer" },
    update: {},
    create: { username: "form-reviewer", passwordHash: "x", role: "ADMIN" },
  });
}

beforeEach(async (ctx) => {
  if (!dbTestsAllowed) ctx.skip();
  await getSettings();
  await clean();
});

afterAll(async () => {
  if (dbTestsAllowed) await clean();
  await prisma.$disconnect();
});

describe("نموذج العائلة على قاعدة الاختبار", () => {
  it("يرفض التحقق برسالة واحدة ولا يكشف سبب الفشل", async () => {
    await createPerson(input({ nationalId: "100200300", birthDate: "1990-06-15", motherName: "فاطمة" }), { isBranchRoot: true });
    await expect(verifyIdentity({ nationalId: "000", birthDate: "1990-06-15", motherName: "فاطمة" }, "ip-miss"))
      .rejects.toThrow(/تعذّر التحقق/);
    await expect(verifyIdentity({ nationalId: "100200300", birthDate: "1991-01-01", motherName: "فاطمة" }, "ip-date"))
      .rejects.toThrow(/تعذّر التحقق/);
    expect(await prisma.publicFormSession.count()).toBe(0);
  });

  it("يقبل أرقامًا عربية والأم المرتبطة بلا نص اسم أم", async () => {
    const mother = await createPerson(input({ gender: "FEMALE", firstName: "خديجة" }));
    const person = await createPerson(input({ nationalId: "445566778", birthDate: "1988-01-02", motherName: null }), { isBranchRoot: true });
    await addParent(person.id, mother.id, { setAsTreeParent: false });
    const arabic = await verifyIdentity({ nationalId: "٤٤٥٥٦٦٧٧٨", birthDate: "1988-01-02", motherName: "خديجه" }, "ip-ar");
    expect(arabic.view.self.id).toBe(person.id);
    expect(arabic.view.self.nationalIdMasked).toBe("•••• 6778");
    expect(arabic.view.self.phone).toBeNull();
  });

  it("يقفل الهوية بعد خمس محاولات ويوثّق القفل بلا الرقم كاملًا", async () => {
    const nationalId = "ID99887766";
    await createPerson(input({ nationalId, birthDate: "1992-03-03", motherName: "فاطمة" }), { isBranchRoot: true });
    for (let i = 0; i < 5; i++) {
      await expect(verifyIdentity({ nationalId, birthDate: "1992-03-03", motherName: "غلط" }, `ip-lock-${i}`)).rejects.toThrow(/تعذّر التحقق/);
    }
    await expect(verifyIdentity({ nationalId, birthDate: "1992-03-03", motherName: "فاطمة" }, "ip-lock-ok")).rejects.toThrow(/تعذّر التحقق/);
    const logs = await prisma.auditLog.findMany({ where: { action: "قفل التحقق من النموذج" } });
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain(nationalId);
  });

  it("النموذج المغلق يعيد 403 حتى مع بيانات صحيحة", async () => {
    await prisma.appSettings.update({ where: { id: 1 }, data: { publicFormEnabled: false } });
    await createPerson(input({ nationalId: "555666777", birthDate: "1990-01-01", motherName: "فاطمة" }), { isBranchRoot: true });
    try {
      await verifyIdentity({ nationalId: "555666777", birthDate: "1990-01-01", motherName: "فاطمة" }, "ip-closed");
      throw new Error("كان يجب أن يُرفض");
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).status).toBe(403);
    }
  });

  it("الإرسال يعلّق الطلب ولا يغيّر السجل، والاعتماد والرفض والجزئي يلتزمون بذلك", async () => {
    const person = await createPerson(input({
      nationalId: "121212121", birthDate: "1985-05-05", motherName: "فاطمة", phone: "0590000000", city: "غزة",
    }), { isBranchRoot: true });
    const session = await verifyIdentity({ nationalId: "121212121", birthDate: "1985-05-05", motherName: "فاطمة" }, "ip-submit");
    const pending = await submitEditRequest(session.view.self.id, {
      self: { phone: "0591111111", city: "رفح" },
    }, "ip-submit", null);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).phone).toBe("0590000000");
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PENDING");

    const admin = await reviewer();
    await reviewEditRequest(pending.id, admin.id, { action: "approve", selfFields: ["phone"] });
    const afterPartial = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(afterPartial.phone).toBe("0591111111");
    expect(afterPartial.city).toBe("غزة");
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PARTIAL");

    const second = await submitEditRequest(person.id, { self: { city: "خانيونس" } }, "ip-submit", null);
    await reviewEditRequest(second.id, admin.id, { action: "reject", note: "غير مكتمل" });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).city).toBe("غزة");
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: second.id } })).status).toBe("REJECTED");
  });

  it("اعتماد ابن جديد يُظهره في الشجرة ويعيد الكنية", async () => {
    const person = await createPerson(input({
      firstName: "أحمد", nationalId: "343434343", birthDate: "1975-04-04", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const created = await submitEditRequest(person.id, {
      newChildren: [{ firstName: "وليد", gender: "MALE", lifeStatus: "ALIVE" }],
    }, "ip-child", null);
    const admin = await reviewer();
    await reviewEditRequest(created.id, admin.id, { action: "approve" });
    const child = await prisma.person.findFirstOrThrow({ where: { firstName: "وليد" } });
    const tree = await buildTree();
    expect(tree.nodes.map((n) => n.id)).toEqual(expect.arrayContaining([person.id, child.id]));
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).kunya).toBe("أبو وليد");
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: created.id } })).status).toBe("APPROVED");
  });

  it("يحذّر إن تغيّر السجل بعد الإرسال ويرفض تعديل قريب مزوّر", async () => {
    const person = await createPerson(input({
      nationalId: "565656565", birthDate: "1993-07-07", motherName: "فاطمة", phone: "0592000000",
    }), { isBranchRoot: true });
    const stranger = await createPerson(input({ firstName: "غريب" }), { isBranchRoot: true });
    const pending = await submitEditRequest(person.id, { self: { phone: "0592222222" } }, "ip-stale", null);
    const current = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    await updatePerson(person.id, { ...personToInput(current), phone: "0593333333" });
    const detail = await getEditRequestDetail(pending.id);
    expect(detail.stale).toBe(true);
    expect(detail.self.find((f) => f.field === "phone")?.current).toBe("0593333333");
    await expect(submitEditRequest(person.id, {
      relativesEdits: [{ personId: stranger.id, changes: { city: "القدس" } }],
    }, "ip-forge", null)).rejects.toThrow(/خارج أسرتك/);
    expect(await prisma.editRequest.count({ where: { personId: person.id } })).toBe(1);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: stranger.id } })).city).toBeNull();
  });

  it("تعارض رقم الهوية لا يطبّق شيئًا ويبقي الطلب معلّقًا", async () => {
    const person = await createPerson(input({
      nationalId: "787878787", birthDate: "1994-08-08", motherName: "فاطمة",
    }), { isBranchRoot: true });
    await createPerson(input({ firstName: "آخر", nationalId: "999888777" }), { isBranchRoot: true });
    const child = await createChildOfSafe(person.id);
    const pending = await submitEditRequest(person.id, {
      relativesEdits: [{ personId: child, changes: { nationalId: "999888777" } }],
    }, "ip-dup", null);
    const admin = await reviewer();
    await expect(reviewEditRequest(pending.id, admin.id, { action: "approve" })).rejects.toThrow(/مستخدم/);
    expect((await prisma.person.findUniqueOrThrow({ where: { id: child } })).nationalId).toBeNull();
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PENDING");
  });
});

async function createChildOfSafe(parentId: string) {
  const { createChildOf } = await import("@/lib/relations");
  const child = await createChildOf(parentId, input({ firstName: "ابن", gender: "MALE" }));
  return child.id;
}
