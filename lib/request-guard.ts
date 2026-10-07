// حماية CSRF لطلبات API غير الآمنة (POST/PUT/PATCH/DELETE): فحص Origin وأنواع المحتوى.
// دوال نقية فوق Headers حتى تُختبر وتعمل داخل middleware (Edge).

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** مسارات تقبل multipart/form أو urlencoded (رفع ملفات ونموذج الدخول الاحتياطي). */
const FORM_PATHS = [
  /^\/api\/auth\/login-form$/,
  /^\/api\/v1\/people\/[^/]+\/photo$/,
  /^\/api\/v1\/import\/preview$/,
  /^\/api\/v1\/database\/import$/,
  /^\/api\/v1\/database\/preview$/,
  /^\/api\/public\/form\/photo$/,
];

export type GuardResult = { ok: true } | { ok: false; status: 403 | 415; message: string };

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method.toUpperCase());
}

/** هل الاتصال HTTPS؟ x-forwarded-proto من الوكيل أولًا، ثم بروتوكول الرابط إن وُجد. */
export function isHttpsHeaders(headers: Headers, url?: string): boolean {
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto) return proto === "https";
  return url ? new URL(url).protocol === "https:" : false;
}

/** أصل الخادم كما يراه المتصفح (Host + بروتوكول x-forwarded-proto من الوكيل). */
export function requestOrigin(headers: Headers, url: string): string {
  const proto =
    headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase() ||
    new URL(url).protocol.replace(":", "");
  const host = headers.get("host")?.trim() || new URL(url).host;
  return `${proto}://${host}`;
}

/**
 * يقبل الطلب فقط إذا طابق Origin أصل الخادم، أو Sec-Fetch-Site=same-origin عند غياب Origin.
 * استثناء: نموذج HTML تنقّلي قد يرسل `Origin: null` (سياسة مرجع صارمة)؛ نقبله فقط لطلبات
 * النماذج (urlencoded/multipart) مع Sec-Fetch-Site=same-origin يضعه المتصفح ولا يستطيع موقع آخر تزويره.
 */
export function checkSameOrigin(headers: Headers, url: string): boolean {
  const origin = headers.get("origin");
  const fetchSite = headers.get("sec-fetch-site");
  if (origin === "null") {
    const ct = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const isForm = ct === "application/x-www-form-urlencoded" || ct === "multipart/form-data";
    return isForm && fetchSite === "same-origin";
  }
  if (origin) return origin === requestOrigin(headers, url);
  return fetchSite === "same-origin";
}

/** يفرض application/json على كل مسار عدا مسارات النماذج/الرفع. غياب الترويسة = جسم فارغ. */
export function checkContentType(pathname: string, headers: Headers): boolean {
  const ct = headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (!ct) return true;
  if (ct === "application/json") return true;
  if (FORM_PATHS.some((re) => re.test(pathname))) {
    return ct === "multipart/form-data" || ct === "application/x-www-form-urlencoded";
  }
  return false;
}

export function guardApiRequest(method: string, url: string, headers: Headers): GuardResult {
  if (isSafeMethod(method)) return { ok: true };
  if (!checkSameOrigin(headers, url)) {
    return { ok: false, status: 403, message: "طلب مرفوض: مصدر غير موثوق" };
  }
  if (!checkContentType(new URL(url).pathname, headers)) {
    return { ok: false, status: 415, message: "نوع المحتوى غير مدعوم" };
  }
  return { ok: true };
}
