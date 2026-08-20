// مصدر الحقيقة الوحيد لرقم إصدار التطبيق (Semantic Versioning).
// يظهر في: /api/health، صفحة الإعدادات/حول، سجل التغييرات، Git tag، اسم حزمة الإصدار.
export const APP_VERSION = "1.2.0";
/** Build metadata is injected by Docker; safe fallbacks keep local dev useful. */
export const BUILD_COMMIT = process.env.APP_BUILD_COMMIT || "dev";
export const BUILD_DATE = process.env.APP_BUILD_DATE || "unknown";
