import { randomUUID } from "node:crypto";
import { access, mkdtemp, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/api";
import { hardDeletePerson } from "@/lib/delete";
import { createPerson, personToInput, updatePerson } from "@/lib/people";
import { addParent, addSpouse, createChildOf } from "@/lib/relations";
import { buildTree } from "@/lib/tree-service";
import { getPersonDetails } from "@/lib/person-details";
import { getSettings } from "@/lib/settings";
import { personCreateSchema, type PersonInput } from "@/lib/validation";
import { pendingPhotoPath } from "@/lib/photos";
import { POST as verifyRoute } from "@/app/api/public/form/verify/route";
import { GET as meRoute } from "@/app/api/public/form/me/route";
import { POST as submitRoute } from "@/app/api/public/form/submit/route";
import { POST as registerRoute } from "@/app/api/public/form/register/route";
import { POST as photoRoute } from "@/app/api/public/form/photo/route";
import {
  attachPendingPhoto,
  formAdminSummary,
  getEditRequestDetail,
  loadFormView,
  MAX_PENDING_NEW_MEMBERS_PER_DAY,
  resetPublicFormLimits,
  reviewEditRequest,
  submitEditRequest,
  submitNewMember,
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
    expect(arabic.view.self.motherName).toBeNull();
    expect(arabic.view.self.linkedMotherName).toBe(mother.fullName);
    const details = await getPersonDetails(person.id, "ADMIN");
    expect(details.motherName).toBeNull();
    expect(details.mother?.fullName).toBe(mother.fullName);
  });

  it("يقفل الهوية بعد خمس محاولات ويوثّق القفل بلا الرقم كاملًا", async () => {
    const nationalId = "ID99887766";
    await createPerson(input({ nationalId, birthDate: "1992-03-03", motherName: "فاطمة" }), { isBranchRoot: true });
    for (let i = 0; i < 5; i++) {
      await expect(verifyIdentity({ nationalId, birthDate: "1992-03-03", motherName: "غلط" }, `ip-lock-${i}`)).rejects.toThrow(/تعذّر التحقق/);
    }
    await expect(verifyIdentity({ nationalId, birthDate: "1992-03-03", motherName: "فاطمة" }, "ip-lock-ok")).rejects.toThrow(/تعذّر التحقق/);
    const logs = await prisma.auditLog.findMany({ where: { action: "قفل التحقق من النموذج" } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain(nationalId);
    await expect(verifyIdentity({ nationalId, birthDate: "1992-03-03", motherName: "فاطمة" }, "ip-lock-again")).rejects.toThrow(/تعذّر التحقق/);
    expect(await prisma.auditLog.count({ where: { action: "قفل التحقق من النموذج" } })).toBe(1);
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

  it("اعتمادان متزامنان: أحدهما 409 والابن يُنشأ مرة واحدة", async () => {
    const person = await createPerson(input({
      firstName: "خالد", nationalId: "202020202", birthDate: "1970-02-02", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const pending = await submitEditRequest(person.id, {
      newChildren: [{ firstName: "توأم", gender: "MALE", lifeStatus: "ALIVE" }],
    }, "ip-race", null);
    const admin = await reviewer();
    const results = await Promise.allSettled([
      reviewEditRequest(pending.id, admin.id, { action: "approve" }),
      reviewEditRequest(pending.id, admin.id, { action: "approve" }),
    ]);
    expect(results.filter((item) => item.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((item) => item.status === "rejected");
    expect(rejected && rejected.status === "rejected" && rejected.reason).toBeInstanceOf(AppError);
    expect((rejected as PromiseRejectedResult).reason.status).toBe(409);
    expect(await prisma.person.count({ where: { firstName: "توأم" } })).toBe(1);
  });

  it("يرث الابن اسم الأب والأم والزوجة اسم العائلة", async () => {
    const person = await createPerson(input({
      firstName: "أحمد", fatherName: "محمد", familyName: "القاسم",
      nationalId: "303030303", birthDate: "1972-03-03", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const wife = await createPerson(input({ firstName: "مريم", gender: "FEMALE" }));
    await addSpouse(person.id, wife.id);
    const pending = await submitEditRequest(person.id, {
      newChildren: [{ firstName: "كريم", gender: "MALE", lifeStatus: "ALIVE", secondaryParentId: wife.id }],
      newSpouses: [{ firstName: "سعاد", lifeStatus: "ALIVE" }],
    }, "ip-names", null);
    const admin = await reviewer();
    await reviewEditRequest(pending.id, admin.id, { action: "approve" });
    const child = await prisma.person.findFirstOrThrow({ where: { firstName: "كريم" } });
    expect(child.fatherName).toBe("أحمد");
    expect(child.grandfatherName).toBe("محمد");
    expect(child.familyName).toBe("القاسم");
    expect(child.motherName).toBe("مريم");
    const spouse = await prisma.person.findFirstOrThrow({ where: { firstName: "سعاد" } });
    expect(spouse.familyName).toBe("القاسم");
    expect(spouse.fatherName).toBeNull();
    expect(spouse.grandfatherName).toBeNull();
  });

  it("يرفض أمًا مزوّرة وتكرار القريب ويبقي هوية القريب كما هي", async () => {
    const person = await createPerson(input({
      nationalId: "404040404", birthDate: "1981-04-04", motherName: "فاطمة",
    }), { isBranchRoot: true });
    await expect(submitEditRequest(person.id, {
      newChildren: [{ firstName: "س", gender: "MALE", secondaryParentId: "99999999-9999-4999-8999-999999999999" }],
    }, "ip-mom", null)).rejects.toThrow(/ليست من أزواج/);
    const child = await createChildOf(person.id, input({ firstName: "ابن", nationalId: "555444333" }));
    await expect(submitEditRequest(person.id, {
      relativesEdits: [
        { personId: child.id, changes: { city: "غزة" } },
        { personId: child.id, changes: { city: "رفح" } },
      ],
    }, "ip-dup-rel", null)).rejects.toThrow(/تكرار/);
    const pending = await submitEditRequest(person.id, {
      relativesEdits: [{ personId: child.id, changes: { nationalId: "999000111", city: "نابلس" } }],
    }, "ip-keep-id", null);
    const payload = (await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).payload as {
      relativesEdits: { changes: Record<string, string> }[];
    };
    expect(payload.relativesEdits[0]?.changes.nationalId).toBeUndefined();
    expect(payload.relativesEdits[0]?.changes.city).toBe("نابلس");
    await expect(submitEditRequest(person.id, {
      self: { birthDate: "2000-01-02", deathDate: "1999-01-01" },
    }, "ip-dates", null)).rejects.toThrow(/الوفاة/);
  });

  it("بطاقات الأقارب بلا تاريخ ميلاد ولا اسم أم", async () => {
    const person = await createPerson(input({
      nationalId: "606060606", birthDate: "1982-06-06", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const child = await createChildOf(person.id, input({
      firstName: "صغير", birthDate: "2010-05-05", motherName: "كنزيسر", nationalId: "123456789",
    }));
    const view = await loadFormView(person.id);
    const card = view.children.find((item) => item.id === child.id);
    expect(card).toBeTruthy();
    expect(card?.birthYear).toBe("2010");
    expect(card?.nationalIdMasked).toBe("•••• 6789");
    expect(card?.prefill).not.toHaveProperty("birthDate");
    expect(card?.prefill).not.toHaveProperty("motherName");
    const packed = JSON.stringify(card);
    expect(packed).not.toContain("2010-05-05");
    expect(packed).not.toContain("كنزيسر");
  });

  it("عنوان local يصل إلى الحد العام مرة واحدة في التدقيق", async () => {
    await createPerson(input({ nationalId: "707070707", birthDate: "1983-07-07", motherName: "فاطمة" }), { isBranchRoot: true });
    for (let i = 0; i < 30; i++) {
      await expect(verifyIdentity({ nationalId: `L${i}X`, birthDate: "1983-07-07", motherName: "فاطمة" }, "local")).rejects.toThrow(/تعذّر التحقق/);
    }
    await expect(verifyIdentity({ nationalId: "LOCKPROBE9988", birthDate: "1983-07-07", motherName: "فاطمة" }, "local")).rejects.toThrow(/تعذّر التحقق/);
    const logs = await prisma.auditLog.findMany({ where: { action: "قفل التحقق من النموذج" } });
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain("LOCKPROBE9988");
  }, 40_000);

  it("المسارات: نموذج مغلق، جلسة منتهية، وكوكي الجلسة", async () => {
    await createPerson(input({ nationalId: "808080808", birthDate: "1984-08-08", motherName: "فاطمة" }), { isBranchRoot: true });
    const opened = await postVerify("808080808");
    expect(opened.status).toBe(200);
    const httpCookie = cookieHeader(opened);
    expect(httpCookie.toLowerCase()).toContain("ft_form=");
    expect(httpCookie.toLowerCase()).not.toContain("__host-ft_form=");
    expect(httpCookie.toLowerCase()).toContain("httponly");
    expect(httpCookie.toLowerCase()).toContain("samesite=strict");
    expect(httpCookie.toLowerCase()).toContain("path=/");
    expect(httpCookie.toLowerCase()).not.toContain("secure");
    const token = cookieValue(opened, "ft_form");

    const secure = await postVerify("808080808", true);
    expect(secure.status).toBe(200);
    const httpsCookie = cookieHeader(secure);
    expect(httpsCookie).toContain("__Host-ft_form=");
    expect(httpsCookie.toLowerCase()).toContain("httponly");
    expect(httpsCookie.toLowerCase()).toContain("samesite=strict");
    expect(httpsCookie.toLowerCase()).toContain("secure");

    await prisma.appSettings.update({ where: { id: 1 }, data: { publicFormEnabled: false } });
    const me = await meRoute(authedGet(token));
    const submit = await submitRoute(authedPost("/api/public/form/submit", token, { self: { city: "غزة" } }));
    const photo = await photoRoute(authedPost("/api/public/form/photo", token, {}));
    for (const res of [me, submit, photo]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: expect.stringMatching(/مغلقة/) });
    }

    await prisma.appSettings.update({ where: { id: 1 }, data: { publicFormEnabled: true } });
    await prisma.publicFormSession.updateMany({ data: { expiresAt: new Date(Date.now() - 60_000) } });
    expect((await meRoute(authedGet(token))).status).toBe(401);
  });

  it("الإرسال ينهي الجلسة، والرفع بعدها لا يمس الطلب، والملف المفقود يُتخطى", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "ft-form-"));
    const previous = process.env.STORAGE_DIR;
    process.env.STORAGE_DIR = dir;
    try {
      await createPerson(input({
        nationalId: "909090909", birthDate: "1986-09-09", motherName: "فاطمة", phone: "0590000000",
      }), { isBranchRoot: true });
      const opened = await postVerify("909090909", false, "1986-09-09");
      const token = cookieValue(opened, "ft_form");
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
      const body = new FormData();
      body.set("photo", new File([new Uint8Array(png)], "p.png", { type: "image/png" }));
      const uploaded = await photoRoute(new NextRequest("http://127.0.0.1/api/public/form/photo", {
        method: "POST",
        headers: { origin: "http://127.0.0.1", host: "127.0.0.1", cookie: `ft_form=${token}` },
        body,
      }));
      expect(uploaded.status).toBe(200);
      const photoUploadId = ((await uploaded.json()) as { photoUploadId: string }).photoUploadId;
      const submitted = await submitRoute(authedPost("/api/public/form/submit", token, { self: { phone: "0592222222" } }));
      expect(submitted.status).toBe(201);
      expect(await prisma.publicFormSession.count()).toBe(0);
      const again = await photoRoute(new NextRequest("http://127.0.0.1/api/public/form/photo", {
        method: "POST",
        headers: { origin: "http://127.0.0.1", host: "127.0.0.1", cookie: `ft_form=${token}` },
        body,
      }));
      expect(again.status).toBe(401);
      const pending = await prisma.editRequest.findFirstOrThrow({ where: { photoUploadId } });
      expect(pending.photoUploadId).toBe(photoUploadId);
      await rm(pendingPhotoPath(photoUploadId), { force: true });
      await rm(pendingPhotoPath(photoUploadId, true), { force: true });
      const admin = await reviewer();
      const reviewed = await reviewEditRequest(pending.id, admin.id, { action: "approve", selfFields: ["phone"], photo: true });
      expect(reviewed.status).toBe("PARTIAL");
      expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).reviewNote).toContain("لم تعد متاحة");
      expect((await prisma.person.findFirstOrThrow({ where: { nationalId: "909090909" } })).phone).toBe("0592222222");

      const session = await verifyIdentity({ nationalId: "909090909", birthDate: "1986-09-09", motherName: "فاطمة" }, "ip-cap");
      const row = await prisma.publicFormSession.findFirstOrThrow({ where: { personId: session.view.self.id } });
      await prisma.publicFormSession.update({ where: { id: row.id }, data: { photoUploads: 10 } });
      await expect(attachPendingPhoto(row.id, randomUUID())).rejects.toMatchObject({ status: 429 });
      expect((await prisma.publicFormSession.findUniqueOrThrow({ where: { id: row.id } })).pendingPhotoId).toBeNull();
    } finally {
      if (previous === undefined) delete process.env.STORAGE_DIR;
      else process.env.STORAGE_DIR = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("تنظيف الصور المعلّقة يُبقي ملف الطلب المعلّق", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "ft-pending-"));
    const previous = process.env.STORAGE_DIR;
    process.env.STORAGE_DIR = dir;
    try {
      const person = await createPerson(input({
        nationalId: "101010101", birthDate: "1987-10-10", motherName: "فاطمة", city: null,
      }), { isBranchRoot: true });
      const kept = randomUUID();
      const orphan = randomUUID();
      await mkdir(path.dirname(pendingPhotoPath(kept)), { recursive: true });
      await writeFile(pendingPhotoPath(kept), "kept");
      await writeFile(pendingPhotoPath(orphan), "orphan");
      const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
      await utimes(pendingPhotoPath(kept), old, old);
      await utimes(pendingPhotoPath(orphan), old, old);
      await submitEditRequest(person.id, { self: { city: "غزة" } }, "ip-clean", kept);
      resetPublicFormLimits();
      await expect(verifyIdentity({ nationalId: "101010101", birthDate: "1987-10-10", motherName: "خطأ" }, "ip-clean-run")).rejects.toThrow(/تعذّر التحقق/);
      await access(pendingPhotoPath(kept));
      await expect(access(pendingPhotoPath(orphan))).rejects.toThrow();
    } finally {
      if (previous === undefined) delete process.env.STORAGE_DIR;
      else process.env.STORAGE_DIR = previous;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("اعتماد الحالة الاجتماعية يثبّتها يدويًا", async () => {
    const person = await createPerson(input({
      nationalId: "121212121", birthDate: "1979-01-09", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const pending = await submitEditRequest(person.id, { self: { maritalStatus: "WIDOWED" } }, "ip-marital", null);
    const admin = await reviewer();
    await reviewEditRequest(pending.id, admin.id, { action: "approve" });
    const saved = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(saved.maritalStatus).toBe("WIDOWED");
    expect(saved.maritalStatusManual).toBe(true);
  });

  it("يعلّم طلب الحالة الاجتماعية القديمًا ويعرض تسمية المؤنث", async () => {
    const person = await createPerson(input({
      firstName: "سلمى", gender: "FEMALE", nationalId: "676767676", birthDate: "1982-02-02", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const pending = await submitEditRequest(person.id, { self: { maritalStatus: "WIDOWED" } }, "ip-stale-marital", null);
    await prisma.person.update({ where: { id: person.id }, data: { maritalStatus: "SINGLE", maritalStatusManual: false } });
    const detail = await getEditRequestDetail(pending.id);
    const field = detail.self.find((row) => row.field === "maritalStatus");
    expect(detail.stale).toBe(true);
    expect(field?.stale).toBe(true);
    expect(field?.after).toBe("أرملة");
  });

  it("اعتماد ابن وأم يعلّم الطرفين دون تثبيت يدوي", async () => {
    const person = await createPerson(input({
      firstName: "خالد", nationalId: "616161616", birthDate: "1976-06-06", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const wife = await createPerson(input({ firstName: "سعاد", gender: "FEMALE" }));
    await addSpouse(person.id, wife.id);
    await prisma.person.updateMany({
      where: { id: { in: [person.id, wife.id] } },
      data: { maritalStatus: null, maritalStatusManual: false },
    });
    const pending = await submitEditRequest(person.id, {
      newChildren: [{ firstName: "وليد", gender: "MALE", lifeStatus: "ALIVE", secondaryParentId: wife.id }],
    }, "ip-mark-child", null);
    const admin = await reviewer();
    await reviewEditRequest(pending.id, admin.id, { action: "approve" });
    const father = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    const mother = await prisma.person.findUniqueOrThrow({ where: { id: wife.id } });
    const child = await prisma.person.findFirstOrThrow({ where: { firstName: "وليد" } });
    expect(father.maritalStatus).toBe("MARRIED");
    expect(father.maritalStatusManual).toBe(false);
    expect(mother.maritalStatus).toBe("MARRIED");
    expect(mother.maritalStatusManual).toBe(false);
    expect(child.maritalStatus).toBeNull();
    expect(child.maritalStatusManual).toBe(false);
  });

  it("اعتماد زوجة يعلّم الطرفين دون تثبيت يدوي", async () => {
    const person = await createPerson(input({
      nationalId: "626262626", birthDate: "1977-07-07", motherName: "فاطمة",
    }), { isBranchRoot: true });
    const pending = await submitEditRequest(person.id, {
      newSpouses: [{ firstName: "هدى", lifeStatus: "ALIVE" }],
    }, "ip-mark-spouse", null);
    const admin = await reviewer();
    await reviewEditRequest(pending.id, admin.id, { action: "approve" });
    const subject = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    const spouse = await prisma.person.findFirstOrThrow({ where: { firstName: "هدى" } });
    expect(subject.maritalStatus).toBe("MARRIED");
    expect(subject.maritalStatusManual).toBe(false);
    expect(spouse.maritalStatus).toBe("MARRIED");
    expect(spouse.maritalStatusManual).toBe(false);
  });

  it("اعتماد فرد جديد يعلّم الأب والأم دون تثبيت يدوي", async () => {
    const father = await createPerson(input({
      firstName: "راشد", fatherName: "علي", familyName: "النجار", nationalId: "636363636", gender: "MALE",
    }), { isBranchRoot: true });
    const mother = await createPerson(input({ firstName: "ليلى", gender: "FEMALE", nationalId: "646464646" }));
    await addSpouse(father.id, mother.id);
    await prisma.person.updateMany({
      where: { id: { in: [father.id, mother.id] } },
      data: { maritalStatus: null, maritalStatusManual: false },
    });
    await submitNewMember({
      firstName: "باسل", fatherName: "راشد", grandfatherName: "علي", gender: "MALE", birthDate: "2012-03-03", nationalId: "656565656",
      motherName: "ليلى", fatherNationalId: "636363636", phone: "0591002003", lifeStatus: "ALIVE",
    }, "ip-mark-new");
    const matched = await prisma.editRequest.findFirstOrThrow({ where: { personId: father.id, kind: "NEW_MEMBER" } });
    const admin = await reviewer();
    await reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: mother.id });
    const dad = await prisma.person.findUniqueOrThrow({ where: { id: father.id } });
    const mom = await prisma.person.findUniqueOrThrow({ where: { id: mother.id } });
    const child = await prisma.person.findFirstOrThrow({ where: { nationalId: "656565656" } });
    expect(dad.maritalStatus).toBe("MARRIED");
    expect(dad.maritalStatusManual).toBe(false);
    expect(mom.maritalStatus).toBe("MARRIED");
    expect(mom.maritalStatusManual).toBe(false);
    expect(child.maritalStatus).toBeNull();
    expect(child.maritalStatusManual).toBe(false);
  });

  it("يسجّل فردًا جديدًا تحت الأب ويخفي نتيجة المطابقة عن المرسِل", async () => {
    const father = await createPerson(input({
      firstName: "خالد", fatherName: "علي", familyName: "النجار", nationalId: "111222333", gender: "MALE",
    }), { isBranchRoot: true });
    const mother = await createPerson(input({ firstName: "سعاد", gender: "FEMALE", nationalId: "333222111" }));
    await addSpouse(father.id, mother.id);
    const matchedBody = {
      firstName: "وليد", fatherName: "خالد", grandfatherName: "سعيد", gender: "MALE", birthDate: "2010-04-04", nationalId: "777888999",
      motherName: "سعاد", fatherNationalId: "111222333", phone: "0591234567", lifeStatus: "ALIVE",
    };
    const unmatchedBody = { ...matchedBody, nationalId: "777888998", fatherNationalId: "000111222" };
    const matchedRes = await registerRoute(postJson("/api/public/form/register", matchedBody));
    const unmatchedRes = await registerRoute(postJson("/api/public/form/register", unmatchedBody));
    expect(matchedRes.status).toBe(201);
    expect(unmatchedRes.status).toBe(201);
    const matchedJson = await matchedRes.json();
    const unmatchedJson = await unmatchedRes.json();
    expect(Object.keys(matchedJson).sort()).toEqual(Object.keys(unmatchedJson).sort());
    expect(matchedJson).toEqual({ reference: expect.any(String) });
    expect(JSON.stringify(matchedJson)).not.toContain("خالد");
    expect(JSON.stringify(unmatchedJson)).not.toContain("خالد");

    const matched = await prisma.editRequest.findFirstOrThrow({ where: { personId: father.id, kind: "NEW_MEMBER" } });
    expect(matched.status).toBe("PENDING");
    expect(matched.payload).toMatchObject({ fatherMatched: true });
    const unmatched = await prisma.editRequest.findFirstOrThrow({ where: { kind: "NEW_MEMBER", personId: null } });
    expect(unmatched.payload).toMatchObject({ fatherMatched: false });
    expect((await formAdminSummary()).pending).toBe(2);

    await createPerson(input({ firstName: "موجود", nationalId: "666555444", gender: "FEMALE" }));
    const duplicate = await registerRoute(postJson("/api/public/form/register", {
      ...matchedBody,
      nationalId: "666555444",
      fatherNationalId: "000111222",
    }));
    expect(duplicate.status).toBe(201);
    const duplicateJson = await duplicate.json();
    expect(Object.keys(duplicateJson).sort()).toEqual(Object.keys(matchedJson).sort());
    expect(duplicateJson).toEqual({ reference: expect.any(String) });
    expect(await prisma.editRequest.count()).toBe(2);

    const detail = await getEditRequestDetail(matched.id);
    expect(detail.kind).toBe("NEW_MEMBER");
    expect(detail.newMember?.lines.find((line) => line.label === "اسم الأب")?.value).toBe("خالد");
    expect(detail.newMember?.lines.find((line) => line.label === "اسم الجد")?.value).toBe("سعيد");
    expect(detail.newMember?.nameMismatch).toBe(true);
    expect(detail.newMember?.father?.id).toBe(father.id);
    expect(detail.newMember?.suggestedMotherId).toBe(mother.id);
    const admin = await reviewer();
    await reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: mother.id });
    const child = await prisma.person.findFirstOrThrow({ where: { nationalId: "777888999" } });
    expect(child.fatherName).toBe("خالد");
    expect(child.grandfatherName).toBe("علي");
    expect(child.familyName).toBe("النجار");
    expect(child.motherName).toBe("سعاد");
    const links = await prisma.parentChild.findMany({ where: { childId: child.id } });
    expect(links.map((l) => l.parentId).sort()).toEqual([father.id, mother.id].sort());
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: matched.id } })).status).toBe("APPROVED");
  });

  it("يرفض اعتماد التسجيل إذا غاب الأب ولا يحفظ هوية مستخدمة والنموذج المغلق والحد", async () => {
    const father = await createPerson(input({ firstName: "سالم", nationalId: "555000111", gender: "MALE" }), { isBranchRoot: true });
    const body = {
      firstName: "ياسر", fatherName: "سالم", grandfatherName: "علي", gender: "MALE", birthDate: "2011-02-02", nationalId: "444000111",
      motherName: "هدى", fatherNationalId: "555000111", phone: "0590001111", lifeStatus: "ALIVE",
    };
    await submitNewMember(body, "ip-missing-father");
    const pending = await prisma.editRequest.findFirstOrThrow({ where: { kind: "NEW_MEMBER" } });
    await prisma.person.update({ where: { id: father.id }, data: { isArchived: true } });
    const admin = await reviewer();
    await expect(reviewEditRequest(pending.id, admin.id, { action: "approve" })).rejects.toThrow(/الأب/);
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("PENDING");

    await prisma.appSettings.update({ where: { id: 1 }, data: { publicFormEnabled: false } });
    await expect(submitNewMember(body, "ip-closed")).rejects.toThrow(/مغلقة/);
    await prisma.appSettings.update({ where: { id: 1 }, data: { publicFormEnabled: true } });

    resetPublicFormLimits();
    for (let i = 0; i < 10; i++) {
      await submitNewMember({ ...body, nationalId: `80000000${i}`, fatherNationalId: "999000111" }, "ip-new-member-limit");
    }
    await expect(submitNewMember({ ...body, nationalId: "800000099", fatherNationalId: "999000111" }, "ip-new-member-limit")).rejects.toMatchObject({ status: 429 });
  });

  it("لا يخزّن تسجيلًا مكررًا أو طلبًا فوق سقف المعلّق", async () => {
    const body = {
      firstName: "ياسر", fatherName: "سالم", grandfatherName: "علي", gender: "MALE" as const, birthDate: "2011-02-02", nationalId: "٤٤٤٠٠٠١١١",
      motherName: "هدى", fatherNationalId: "000111222", phone: "0590001111", lifeStatus: "ALIVE" as const,
    };
    const first = await submitNewMember(body, "ip-dup-member");
    const second = await submitNewMember({ ...body, nationalId: "444000111" }, "ip-dup-member-2");
    expect(first).toEqual({ reference: expect.any(String) });
    expect(second).toEqual({ reference: expect.any(String) });
    expect(await prisma.editRequest.count({ where: { kind: "NEW_MEMBER" } })).toBe(1);

    await prisma.editRequest.deleteMany();
    await prisma.editRequest.createMany({
      data: Array.from({ length: MAX_PENDING_NEW_MEMBERS_PER_DAY }, (_, i) => ({
        kind: "NEW_MEMBER" as const,
        payload: { newMember: { nationalId: `7${String(i).padStart(8, "0")}` }, fatherMatched: false },
      })),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const blocked = await submitNewMember({ ...body, nationalId: "444000222" }, "ip-cap-member");
    expect(blocked).toEqual({ reference: expect.any(String) });
    expect(await prisma.editRequest.count({ where: { kind: "NEW_MEMBER" } })).toBe(MAX_PENDING_NEW_MEMBERS_PER_DAY);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("يرفض اعتماد غير المطابق والأم الخطأ والتكرار، ويبقي الطلب بعد حذف الأب", async () => {
    const father = await createPerson(input({
      firstName: "خالد", nationalId: "111222333", gender: "MALE",
    }), { isBranchRoot: true });
    const mother = await createPerson(input({ firstName: "سعاد", gender: "FEMALE", nationalId: "333222111" }));
    const stranger = await createPerson(input({ firstName: "ليلى", gender: "FEMALE", nationalId: "333222000" }));
    const maleSpouse = await createPerson(input({ firstName: "سامي", gender: "MALE", nationalId: "333222001" }));
    await addSpouse(father.id, mother.id);
    await addSpouse(father.id, maleSpouse.id);
    const body = {
      firstName: "وليد", fatherName: "خالد", grandfatherName: "علي", gender: "MALE" as const, birthDate: "2010-04-04", nationalId: "777888999",
      motherName: "سعاد", fatherNationalId: "111222333", phone: "0591234567", lifeStatus: "ALIVE" as const,
    };
    await submitNewMember({ ...body, nationalId: "777888991", fatherNationalId: "000111222" }, "ip-unmatched");
    const unmatched = await prisma.editRequest.findFirstOrThrow({ where: { personId: null, kind: "NEW_MEMBER" } });
    const admin = await reviewer();
    await expect(reviewEditRequest(unmatched.id, admin.id, { action: "approve" })).rejects.toMatchObject({ status: 422 });
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: unmatched.id } })).status).toBe("PENDING");

    await submitNewMember(body, "ip-mother-checks");
    const matched = await prisma.editRequest.findFirstOrThrow({ where: { personId: father.id, kind: "NEW_MEMBER" } });
    await expect(reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: stranger.id })).rejects.toMatchObject({ status: 422 });
    await expect(reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: maleSpouse.id })).rejects.toMatchObject({ status: 422 });
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: matched.id } })).status).toBe("PENDING");

    await reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: mother.id });
    await expect(reviewEditRequest(matched.id, admin.id, { action: "approve", motherId: mother.id })).rejects.toMatchObject({ status: 409 });

    await submitNewMember({ ...body, nationalId: "777888992" }, "ip-delete-father");
    const pending = await prisma.editRequest.findFirstOrThrow({ where: { personId: father.id, status: "PENDING" } });
    await hardDeletePerson(father.id);
    const kept = await prisma.editRequest.findUniqueOrThrow({ where: { id: pending.id } });
    expect(kept.personId).toBeNull();
    expect(kept.payload).toMatchObject({ fatherMatched: true });
    const detail = await getEditRequestDetail(kept.id);
    expect(detail.newMember?.father).toBeNull();
    await expect(reviewEditRequest(kept.id, admin.id, { action: "approve" })).rejects.toMatchObject({ status: 422 });
    expect((await prisma.editRequest.findUniqueOrThrow({ where: { id: kept.id } })).status).toBe("PENDING");
    expect(await prisma.auditLog.count({ where: { entityId: father.id, action: "حذف شخص" } })).toBe(1);
  });

  it("يرفض هوية التسجيل غير الرقمية ويبقي الهوية القديمة ما لم تتغيّر", async () => {
    const bad = await registerRoute(postJson("/api/public/form/register", {
      firstName: "وليد", fatherName: "خالد", grandfatherName: "علي", gender: "MALE", birthDate: "2010-04-04",
      nationalId: "abc", motherName: "سعاد", fatherNationalId: "111222333", phone: "0591234567", lifeStatus: "ALIVE",
    }));
    expect(bad.status).toBe(422);
    const json = await bad.json();
    expect(json.error).toBe("رقم الهوية يجب أن يكون 9 أرقام");
    expect(json.details).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ["nationalId"], message: "رقم الهوية يجب أن يكون 9 أرقام" }),
    ]));
    expect(await prisma.editRequest.count()).toBe(0);

    const person = await createPerson(input({ nationalId: "ID99887766", phone: "0591111111" }), { isBranchRoot: true });
    const current = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    await updatePerson(person.id, { ...personToInput(current), phone: "0592222222" });
    expect((await prisma.person.findUniqueOrThrow({ where: { id: person.id } })).nationalId).toBe("ID99887766");
    await expect(updatePerson(person.id, { ...personToInput(current), nationalId: "12" })).rejects.toMatchObject({ status: 422 });
    const kept = await prisma.person.findUniqueOrThrow({ where: { id: person.id } });
    expect(kept.nationalId).toBe("ID99887766");
    expect(kept.phone).toBe("0592222222");
  });
});

function cookieHeader(res: Response) {
  const listed = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  return listed.length ? listed.join("; ") : (res.headers.get("set-cookie") ?? "");
}

function cookieValue(res: Response, name: string) {
  const header = cookieHeader(res);
  const part = header.split(";").map((item) => item.trim()).find((item) => item.startsWith(`${name}=`));
  return decodeURIComponent((part ?? "").slice(name.length + 1));
}

function postVerify(nationalId: string, secure = false, birthDate = "1984-08-08") {
  const url = secure ? "https://tree.example/api/public/form/verify" : "http://127.0.0.1/api/public/form/verify";
  const headers: Record<string, string> = {
    origin: secure ? "https://tree.example" : "http://127.0.0.1",
    host: secure ? "tree.example" : "127.0.0.1",
    "content-type": "application/json",
  };
  if (secure) headers["x-forwarded-proto"] = "https";
  return verifyRoute(new NextRequest(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ nationalId, birthDate, motherName: "فاطمة" }),
  }));
}

function authedGet(token: string) {
  return new NextRequest("http://127.0.0.1/api/public/form/me", {
    headers: { cookie: `ft_form=${token}`, host: "127.0.0.1" },
  });
}

function postJson(pathname: string, body: unknown) {
  return new NextRequest(`http://127.0.0.1${pathname}`, {
    method: "POST",
    headers: { origin: "http://127.0.0.1", host: "127.0.0.1", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function authedPost(pathname: string, token: string, body: unknown) {
  return new NextRequest(`http://127.0.0.1${pathname}`, {
    method: "POST",
    headers: {
      origin: "http://127.0.0.1",
      host: "127.0.0.1",
      "content-type": "application/json",
      cookie: `ft_form=${token}`,
    },
    body: JSON.stringify(body),
  });
}

async function createChildOfSafe(parentId: string) {
  const { createChildOf } = await import("@/lib/relations");
  const child = await createChildOf(parentId, input({ firstName: "ابن", gender: "MALE" }));
  return child.id;
}
