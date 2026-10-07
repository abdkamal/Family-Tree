import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/request-guard";
import { SESSION_COOKIE, SESSION_COOKIE_SECURE } from "@/lib/cookie-names";

/**
 * خط الدفاع الأول فقط: (1) فحص Origin/Content-Type لكل طلب API غير آمن،
 * (2) توجيه الصفحات إلى /login عند غياب كوكي الجلسة. التحقق الحقيقي من
 * الجلسة يتم في كل صفحة خادمة (requirePageUser) وكل معالج API.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (pathname.startsWith("/api/")) {
    const result = guardApiRequest(req.method, req.url, req.headers);
    if (!result.ok) {
      return NextResponse.json({ error: result.message }, { status: result.status });
    }
    return NextResponse.next();
  }

  if (pathname === "/login") return NextResponse.next();
  const hasCookie =
    req.cookies.has(SESSION_COOKIE_SECURE) || req.cookies.has(SESSION_COOKIE);
  if (!hasCookie) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  // كل مسارات API (حتى بامتداد)، وكل الصفحات عدا ملفات Next الساكنة والملفات بامتداد
  matcher: ["/api/:path*", "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
