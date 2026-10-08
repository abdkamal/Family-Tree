import { NextResponse } from "next/server";
import { FORM_COOKIE, FORM_COOKIE_SECURE, formCookieName } from "./cookie-names";
import { FORM_SESSION_MS } from "./public-form";
import { isSecureRequest } from "./session";

export function readFormToken(request: Request): string | undefined {
  const secure = isSecureRequest(request);
  const header = request.headers.get("cookie") ?? "";
  const name = formCookieName(secure);
  const parts = header.split(";").map((p) => p.trim());
  const hit = parts.find((p) => p.startsWith(`${name}=`));
  if (!hit) return undefined;
  return decodeURIComponent(hit.slice(name.length + 1));
}

/** علم غير سري يقرأه المتصفح ليعرف أن جلسة النموذج محتملة، دون كشف الرمز (يبقى HttpOnly). */
const FORM_HINT = "ft_form_hint";

export function setFormCookie(res: NextResponse, token: string, secure: boolean) {
  const maxAge = Math.floor(FORM_SESSION_MS / 1000);
  res.cookies.set(formCookieName(secure), token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge,
  });
  res.cookies.set(FORM_HINT, "1", {
    httpOnly: false,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge,
  });
  return res;
}

export function clearFormCookie(res: NextResponse) {
  const base = { httpOnly: true, sameSite: "strict" as const, path: "/", maxAge: 0 };
  res.cookies.set(FORM_COOKIE, "", { ...base, secure: false });
  res.cookies.set(FORM_COOKIE_SECURE, "", { ...base, secure: true });
  const hint = { httpOnly: false, sameSite: "strict" as const, path: "/", maxAge: 0 };
  res.cookies.set(FORM_HINT, "", { ...hint, secure: false });
  res.cookies.set(FORM_HINT, "", { ...hint, secure: true });
  return res;
}
