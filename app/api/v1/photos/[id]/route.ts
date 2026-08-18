import { NextRequest, NextResponse } from "next/server";
import { requireUser, handle, fail } from "@/lib/api";
import { readPhoto } from "@/lib/photos";

type Params = { params: Promise<{ id: string }> };

// تقديم الصور خلف تسجيل الدخول (لا مجلد عام)
export async function GET(req: NextRequest, { params }: Params) {
  return handle(async () => {
    await requireUser();
    const { id } = await params;
    const thumb = new URL(req.url).searchParams.get("thumb") === "1";
    const buf = await readPhoto(id, thumb);
    if (!buf) return fail("الصورة غير موجودة", 404);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, max-age=3600",
      },
    });
  });
}
