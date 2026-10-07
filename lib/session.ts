import { cookies } from "next/headers";
import {
  SESSION_TTL_MS,
  getUserBySessionToken,
  type SessionUser,
} from "./auth";
import { SESSION_COOKIE, SESSION_COOKIE_SECURE } from "./cookie-names";

export function isSecureRequest(request: Request): boolean {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  return forwardedProto === "https" || new URL(request.url).protocol === "https:";
}

/** يقرأ الرمز من الاسم الجديد (__Host-) ثم القديم للتوافق مع الجلسات الحالية. */
function readToken(store: Awaited<ReturnType<typeof cookies>>): string | undefined {
  return store.get(SESSION_COOKIE_SECURE)?.value ?? store.get(SESSION_COOKIE)?.value;
}

/** يقرأ المستخدم الحالي من كوكي الجلسة (للمكوّنات الخادمة ومعالجات API). */
export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return getUserBySessionToken(readToken(store));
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
  const store = await cookies();
  return readToken(store);
}
