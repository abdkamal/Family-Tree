import { NextRequest } from "next/server";
import { handle, ok, fail, requireAdmin, assertBodySize } from "@/lib/api";
import { prisma } from "@/lib/db";
import { saveUpload, deletePhoto, MAX_UPLOAD_REQUEST_BYTES } from "@/lib/photos";
import { recordAudit } from "@/lib/audit";

type Params = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const person = await prisma.person.findUnique({ where: { id } });
    if (!person) return fail("الشخص غير موجود", 404);

    assertBodySize(req, MAX_UPLOAD_REQUEST_BYTES);
    const form = await req.formData();
    const file = form.get("photo");
    if (!(file instanceof File)) return fail("لم يتم إرسال صورة", 400);

    const photoId = await saveUpload(file);
    const old = person.photoId;
    await prisma.person.update({ where: { id }, data: { photoId } });
    if (old) await deletePhoto(old);
    await recordAudit({ actorUserId: user.id, action: "تحديث صورة", entityType: "person", entityId: id, summary: "تمت إضافة أو تغيير صورة الشخص" });
    return ok({ photoId });
  });
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  return handle(async () => {
    const user = await requireAdmin();
    const { id } = await params;
    const person = await prisma.person.findUnique({ where: { id } });
    if (!person) return fail("الشخص غير موجود", 404);
    if (person.photoId) {
      await deletePhoto(person.photoId);
      await prisma.person.update({ where: { id }, data: { photoId: null } });
    }
    await recordAudit({ actorUserId: user.id, action: "حذف صورة", entityType: "person", entityId: id, summary: "تم حذف صورة الشخص" });
    return ok({ ok: true });
  });
}
