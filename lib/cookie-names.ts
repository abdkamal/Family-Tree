// أسماء كوكي الجلسة (ملف بلا اعتماديات ليعمل في middleware أيضًا).
/** الاسم العادي — يُستخدم عند التشغيل عبر http فقط (شبكة محلية/نسخة offline). */
export const SESSION_COOKIE = "ft_session";
/** عند HTTPS: بادئة __Host- تمنع cookie tossing من نطاقات شقيقة (يتطلب Secure و Path=/ بلا Domain). */
export const SESSION_COOKIE_SECURE = "__Host-ft_session";

/**
 * اسم الكوكي المعتمد حسب نوع الاتصال. عبر HTTPS نقرأ __Host- فقط ونتجاهل الاسم
 * القديم تمامًا (قبوله يُبقي cookie tossing ممكنًا)؛ عبر http نقرأ الاسم العادي.
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? SESSION_COOKIE_SECURE : SESSION_COOKIE;
}

/** جلسة النموذج العام. نفس قاعدة __Host- عند HTTPS. */
export const FORM_COOKIE = "ft_form";
export const FORM_COOKIE_SECURE = "__Host-ft_form";

export function formCookieName(secure: boolean): string {
  return secure ? FORM_COOKIE_SECURE : FORM_COOKIE;
}
