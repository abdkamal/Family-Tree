import { cookies, headers } from "next/headers";
import {
  SESSION_TTL_MS,
  getUserBySessionToken,
  type SessionUser,
} from "./auth";
import { SESSION_COOKIE, SESSION_COOKIE_SECURE, sessionCookieName } from "./cookie-names";
import { isHttpsHeaders } from "./request-guard";

export function isSecureRequest(request: Request): boolean {
  return isHttpsHeaders(request.headers, request.url);
}

/** يقرأ الرمز من الكوكي المناسب لنوع الاتصال (HTTPS ⇒ __Host- فقط). */
async function readToken(): Promise<string | undefined> {
  const [store, h] = await Promise.all([cookies(), headers()]);
  return store.get(sessionCookieName(isHttpsHeaders(h)))?.value;
}

/** يقرأ المستخدم الحالي من كوكي الجلسة (للمكوّنات الخادمة ومعالجات API). */
export async function getCurrentUser(): Promise<SessionUser | null> {
  return getUserBySessionToken(await readToken());
}

export async function setSessionCookie(token: string, secure = false) {
  const store = await cookies();
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
  if (secure) {
    // __Host-: Secure + Path=/ + بلا Domain؛ ونمسح الكوكي القديم حتى لا يبقى ظلًّا
    store.set(SESSION_COOKIE_SECURE, token, { ...opts, secure: true });
    store.set(SESSION_COOKIE, "", { ...opts, secure: true, maxAge: 0 });
  } else {
    store.set(SESSION_COOKIE, token, { ...opts, secure: false });
  }
}

export async function clearSessionCookie(secure = false) {
  const store = await cookies();
  const opts = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: 0 };
  store.set(SESSION_COOKIE, "", { ...opts, secure });
  // الكوكي ذو البادئة __Host- لا يُقبل مسحه بلا Secure
  store.set(SESSION_COOKIE_SECURE, "", { ...opts, secure: true });
}

export async function readSessionToken(): Promise<string | undefined> {
  return readToken();
}
