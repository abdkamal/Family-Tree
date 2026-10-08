// مصدر الحقيقة الوحيد لرقم إصدار التطبيق (Semantic Versioning).
// يظهر في: /api/health، صفحة الإعدادات/حول، سجل التغييرات، Git tag، اسم حزمة الإصدار.
export const APP_VERSION = "1.5.0";
/** Build metadata is injected by Docker; safe fallbacks keep local dev useful. */
export const BUILD_COMMIT = process.env.APP_BUILD_COMMIT || "dev";
export const BUILD_DATE = process.env.APP_BUILD_DATE || "unknown";
/** Development compose overrides this without changing the release source version. */
export const APP_MODE = process.env.APP_MODE || process.env.NODE_ENV || "production";
