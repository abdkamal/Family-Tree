import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { fail, handle, requireAdmin } from "@/lib/api";
import { readPendingPhoto } from "@/lib/photos";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    await requireAdmin();
    const { id } = await params;
    const row = await prisma.editRequest.findUnique({ where: { id }, select: { photoUploadId: true } });
    if (!row?.photoUploadId) return fail("لا توجد صورة مرفقة", 404);
    const bytes = await readPendingPhoto(row.photoUploadId);
    if (!bytes) return fail("الصورة لم تعد متاحة", 404);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, no-store" },
    });
  });
}
