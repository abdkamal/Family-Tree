import { NextRequest, NextResponse } from "next/server";
import { attemptLogin } from "@/lib/auth";
import { isSecureRequest, setSessionCookie } from "@/lib/session";
import { loginSchema } from "@/lib/validation";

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

  const result = await attemptLogin(parsed.data.username, parsed.data.password);
  if (!result.ok) {
    const error = result.reason === "locked" ? "locked" : "invalid";
    return redirect(`/login?error=${error}`);
  }

  await setSessionCookie(result.token, isSecureRequest(req));
  return redirect(result.user.mustChangePassword ? "/change-password" : "/");
}
