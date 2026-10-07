import { recordAudit } from "./audit";
import type { attemptLogin } from "./auth";

type LoginResult = Awaited<ReturnType<typeof attemptLogin>>;

/** يوثّق نتيجة محاولة الدخول (نجاح/فشل/قفل) دون تسجيل كلمات المرور أو أسماء مجهولة. */
export async function auditLogin(result: LoginResult, username: string) {
  if (result.ok) {
    await recordAudit({
      actorUserId: result.user.id,
      action: "تسجيل دخول",
      entityType: "user",
      entityId: result.user.id,
      entityLabel: result.user.username,
      summary: "تسجيل دخول ناجح",
    });
    return;
  }
  // لا نكتب اسمًا لا يطابق حسابًا (قد يحتوي كلمة مرور أُدخلت في خانة الاسم)
  const known = !!result.userId;
  await recordAudit({
    actorUserId: result.userId ?? null,
    action: result.lockedNow ? "قفل حساب" : "فشل تسجيل دخول",
    entityType: "user",
    entityId: result.userId ?? null,
    entityLabel: known ? username : "غير معروف",
    summary: result.lockedNow
      ? "قُفل الحساب مؤقتًا بسبب محاولات فاشلة متكررة"
      : result.reason === "disabled"
        ? "محاولة دخول لحساب معطّل"
        : "محاولة دخول فاشلة",
  });
}
