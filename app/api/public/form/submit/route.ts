import { NextRequest } from "next/server";
import { assertBodySize, fail, handle, ok, AppError } from "@/lib/api";
import { clearFormCookie, readFormToken } from "@/lib/form-cookie";
import { formClientIp, personIdFromFormToken, submitEditRequest } from "@/lib/public-form";

export async function POST(req: NextRequest) {
  return handle(async () => {
    try {
      assertBodySize(req, 256 * 1024);
      const session = await personIdFromFormToken(readFormToken(req));
      const body = await req.json().catch(() => null);
      const result = await submitEditRequest(session.personId, body, formClientIp(req.headers), session.pendingPhotoId, session.id);
      const res = ok(result, { status: 201 });
      return clearFormCookie(res);
    } catch (error) {
      if (error instanceof AppError && error.status === 403) return fail(error.message, 403);
      throw error;
    }
  });
}
