// أسماء كوكي الجلسة (ملف بلا اعتماديات ليعمل في middleware أيضًا).
/** الاسم القديم/العادي — يُستخدم عند التشغيل عبر http (شبكة محلية/نسخة offline). */
export const SESSION_COOKIE = "ft_session";
/** عند HTTPS: بادئة __Host- تمنع cookie tossing من نطاقات شقيقة (يتطلب Secure و Path=/ بلا Domain). */
export const SESSION_COOKIE_SECURE = "__Host-ft_session";
