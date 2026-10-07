import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getCurrentUser } from "./session";
import type { SessionUser } from "./auth";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function fail(message: string, status = 400, extra?: unknown) {
  return NextResponse.json({ error: message, details: extra }, { status });
}

/** رمز خطأ Prisma المعروف (P2002 تكرار، P2025 غير موجود) دون استيراد العميل هنا. */
function prismaErrorCode(err: unknown): string | null {
  const e = err as { name?: string; code?: unknown } | null;
  return e?.name === "PrismaClientKnownRequestError" && typeof e.code === "string"
    ? e.code
    : null;
}

/** يلفّ معالجًا ويحوّل الأخطاء إلى استجابات عربية آمنة بلا تسريب تفاصيل. */
export async function handle(
  fn: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      return fail(first?.message ?? "بيانات غير صالحة", 422, err.issues);
    }
    if (err instanceof AppError) {
      return fail(err.message, err.status);
    }
    const code = prismaErrorCode(err);
    if (code === "P2002") return fail("القيمة مكرّرة ومستخدمة بالفعل", 409);
    if (code === "P2025") return fail("العنصر المطلوب غير موجود", 404);
    // خطأ غير متوقّع: سجّل تقنيًا بلا بيانات حساسة
    console.error("[api] unhandled error:", (err as Error)?.message);
    return fail("حدث خطأ غير متوقّع. حاول مجددًا.", 500);
  }
}

/** فحص مبكر لـ Content-Length قبل قراءة الجسم (الوكيل Caddy يفرض حدًّا مماثلًا). */
export function assertBodySize(req: Request, maxBytes: number) {
  const len = Number(req.headers.get("content-length"));
  if (Number.isFinite(len) && len > maxBytes) {
    throw new AppError("حجم الطلب أكبر من الحد المسموح", 413);
  }
}

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** allowMustChange: يسمح بالمرور مع كلمة مرور مؤقتة (تغيير كلمة المرور فقط). */
export async function requireUser(
  opts: { allowMustChange?: boolean } = {},
): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new AppError("يجب تسجيل الدخول", 401);
  if (user.mustChangePassword && !opts.allowMustChange) {
    throw new AppError("يجب تغيير كلمة المرور المؤقتة أولًا", 403);
  }
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new AppError("هذه العملية للمدير فقط", 403);
  return user;
}
