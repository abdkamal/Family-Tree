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

export function setFormCookie(res: NextResponse, token: string, secure: boolean) {
  res.cookies.set(formCookieName(secure), token, {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    secure,
    maxAge: Math.floor(FORM_SESSION_MS / 1000),
  });
  return res;
}

export function clearFormCookie(res: NextResponse) {
  const base = { httpOnly: true, sameSite: "strict" as const, path: "/", maxAge: 0 };
  res.cookies.set(FORM_COOKIE, "", { ...base, secure: false });
  res.cookies.set(FORM_COOKIE_SECURE, "", { ...base, secure: true });
  return res;
}
