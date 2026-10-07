// محدّد معدّل في الذاكرة مع تنظيف دوري للمفاتيح المنتهية (يمنع نمو الخريطة بلا حد).

export interface RateLimiter {
  /** يسجّل محاولة؛ يعيد true إذا تجاوز المفتاح الحد داخل النافذة. */
  hit(key: string, now?: number): boolean;
  /** يمسح مفتاحًا (نجاح التحقق يعيد العدّ). */
  reset(key: string): void;
  size(): number;
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  maxKeys?: number;
}): RateLimiter {
  const { windowMs, max, maxKeys = 10_000 } = opts;
  const records = new Map<string, { count: number; ts: number }>();

  function prune(now: number) {
    for (const [k, r] of records) {
      if (now - r.ts > windowMs) records.delete(k);
    }
    // سقف صلب: عند الامتلاء نحذف الأقدم (ترتيب الإدراج)
    while (records.size >= maxKeys) {
      const oldest = records.keys().next().value;
      if (oldest === undefined) break;
      records.delete(oldest);
    }
  }

  return {
    hit(key, now = Date.now()) {
      const rec = records.get(key);
      if (!rec || now - rec.ts > windowMs) {
        if (records.size >= maxKeys) prune(now);
        records.set(key, { count: 1, ts: now });
        return false;
      }
      rec.count += 1;
      return rec.count > max;
    },
    reset(key) {
      records.delete(key);
    },
    size: () => records.size,
  };
}

/**
 * عنوان العميل. لا نثق بـ X-Forwarded-For إلا عند TRUST_PROXY=1
 * (أي أن التطبيق خلف وكيل موثوق مثل Caddy يستبدل الترويسة)، وإلا يستطيع
 * أي عميل تزويرها لتفادي الحد.
 */
export function clientIp(
  headers: Headers,
  trustProxy: boolean = process.env.TRUST_PROXY === "1",
): string {
  if (trustProxy) {
    const xff = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (xff) return xff;
    const real = headers.get("x-real-ip")?.trim();
    if (real) return real;
  }
  return "local";
}

/**
 * محدّد الدخول: لكل (IP+مستخدم) بحد صارم، ولكل IP بحد أوسع. عند جهل IP العميل
 * ("local": بلا TRUST_PROXY) لا نطبّق حد IP المشترك — وإلا استنفد مهاجم واحد حصة الجميع
 * وحجب كل المستخدمين؛ نعتمد حد اسم المستخدم وحده (القفل الذرّي للحساب يكمّله).
 * حد الإنتاج 10 لكل مستخدم و30 لكل IP في الدقيقة.
 * E2E_RELAX_LOGIN_LIMIT=1 يرفع الحد لتشغيل Playwright فقط (يُضبط في CI، لا في compose، وليس الافتراضي).
 */
export function loginLimitMax(): { user: number; ip: number } {
  if (process.env.E2E_RELAX_LOGIN_LIMIT === "1") return { user: 10_000, ip: 10_000 };
  return { user: 10, ip: 30 };
}

export function createLoginLimiter(trustProxy?: () => boolean) {
  const max = loginLimitMax();
  const perUser = createRateLimiter({ windowMs: 60_000, max: max.user });
  const perIp = createRateLimiter({ windowMs: 60_000, max: max.ip });
  return function limited(headers: Headers, username: string): boolean {
    const ip = clientIp(headers, trustProxy ? trustProxy() : undefined);
    const byIp = ip === "local" ? false : perIp.hit(ip);
    const byUser = perUser.hit(`${ip}|${username.toLowerCase()}`);
    return byIp || byUser;
  };
}

export const loginRateLimited = createLoginLimiter();
