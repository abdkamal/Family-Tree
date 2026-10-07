import { NextRequest, NextResponse } from "next/server";
import { attemptLogin } from "@/lib/auth";
import { isSecureRequest, setSessionCookie } from "@/lib/session";
import { loginSchema } from "@/lib/validation";
import { loginRateLimited } from "@/lib/rate-limit";
import { auditLogin } from "@/lib/login-audit";

function redirect(location: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: location },
  });
}

/**
 * Progressive-enhancement fallback for slow tunnels: the login form still
 * works when the client-side JavaScript bundle has not finished loading.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const parsed = loginSchema.safeParse({
    username: form.get("username"),
    password: form.get("password"),
  });

  if (!parsed.success) return redirect("/login?error=invalid");
  if (loginRateLimited(req.headers, parsed.data.username)) {
    return redirect("/login?error=rate");
  }

  const result = await attemptLogin(parsed.data.username, parsed.data.password);
  await auditLogin(result, parsed.data.username);
  // الخطأ والقفل برمز واحد لعدم كشف وجود الحساب
  if (!result.ok) return redirect("/login?error=invalid");

  await setSessionCookie(result.token, isSecureRequest(req));
  return redirect(result.user.mustChangePassword ? "/change-password" : "/");
}
