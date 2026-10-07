import { NextRequest } from "next/server";
import { handle, ok, fail } from "@/lib/api";
import { attemptLogin } from "@/lib/auth";
import { isSecureRequest, setSessionCookie } from "@/lib/session";
import { loginSchema } from "@/lib/validation";
import { loginRateLimited } from "@/lib/rate-limit";
import { auditLogin } from "@/lib/login-audit";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const body = await req.json();
    const { username, password } = loginSchema.parse(body);
    if (loginRateLimited(req.headers, username)) {
      return fail("محاولات كثيرة جدًا. انتظر قليلًا ثم حاول مجددًا.", 429);
    }

    const result = await attemptLogin(username, password);
    await auditLogin(result, username);
    if (!result.ok) {
      // رسالة واحدة للخطأ والقفل والتعطيل لعدم كشف وجود الحساب
      return fail("اسم المستخدم أو كلمة المرور غير صحيحة، أو الحساب مقفل مؤقتًا", 401);
    }
    await setSessionCookie(result.token, isSecureRequest(req));
    return ok({
      user: {
        username: result.user.username,
        role: result.user.role,
        mustChangePassword: result.user.mustChangePassword,
      },
    });
  });
}
