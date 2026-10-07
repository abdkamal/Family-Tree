import { NextRequest } from "next/server";
import { fail, ok, assertBodySize, AppError } from "@/lib/api";
import { formClientIp, verifyIdentity } from "@/lib/public-form";
import { VERIFY_ERROR } from "@/lib/public-form-match";
import { setFormCookie } from "@/lib/form-cookie";
import { isSecureRequest } from "@/lib/session";

export async function POST(req: NextRequest) {
  try {
    assertBodySize(req, 16 * 1024);
    const body = await req.json().catch(() => null);
    const result = await verifyIdentity(body, formClientIp(req.headers));
    const res = ok(result.view);
    return setFormCookie(res, result.token, isSecureRequest(req));
  } catch (error) {
    if (error instanceof AppError && error.status === 403) return fail(error.message, 403);
    if (error instanceof AppError) return fail(VERIFY_ERROR, 401);
    console.error("[public-form] verify:", (error as Error)?.message);
    return fail(VERIFY_ERROR, 401);
  }
}
