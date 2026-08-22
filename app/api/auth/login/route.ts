import { NextRequest } from "next/server";
import { handle, ok, fail } from "@/lib/api";
import { attemptLogin } from "@/lib/auth";
import { isSecureRequest, setSessionCookie } from "@/lib/session";
import { loginSchema } from "@/lib/validation";

// حد بسيط لمعدّل المحاولات لكل IP في الذاكرة
const attempts = new Map<string, { count: number; ts: number }>();
const WINDOW = 60_000;
const MAX_PER_WINDOW = 10;

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now - rec.ts > WINDOW) {
    attempts.set(ip, { count: 1, ts: now });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_PER_WINDOW;
}

export async function POST(req: NextRequest) {
  return handle(async () => {
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "local";
    if (rateLimited(ip)) {
      return fail("محاولات كثيرة جدًا. انتظر قليلًا ثم حاول مجددًا.", 429);
    }

    const body = await req.json();
    const { username, password } = loginSchema.parse(body);
    const result = await attemptLogin(username, password);
    if (!result.ok) {
      if (result.reason === "locked") {
        return fail("تم قفل الحساب مؤقتًا بسبب المحاولات. حاول لاحقًا.", 423);
      }
      // رسالة عامة لعدم كشف وجود المستخدم
      return fail("اسم المستخدم أو كلمة المرور غير صحيحة", 401);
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
