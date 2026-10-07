import { NextRequest } from "next/server";
import { assertBodySize, fail, handle, ok, AppError } from "@/lib/api";
import { readFormToken } from "@/lib/form-cookie";
import { attachPendingPhoto, personIdFromFormToken } from "@/lib/public-form";
import { MAX_UPLOAD_REQUEST_BYTES, savePendingUpload } from "@/lib/photos";

export async function POST(req: NextRequest) {
  return handle(async () => {
    try {
      const session = await personIdFromFormToken(readFormToken(req));
      assertBodySize(req, MAX_UPLOAD_REQUEST_BYTES);
      const form = await req.formData();
      const file = form.get("photo");
      if (!(file instanceof File)) return fail("لم يتم إرسال صورة", 400);
      const photoId = await savePendingUpload(file);
      await attachPendingPhoto(session.id, photoId);
      return ok({ photoUploadId: photoId });
    } catch (error) {
      if (error instanceof AppError && error.status === 403) return fail(error.message, 403);
      throw error;
    }
  });
}
