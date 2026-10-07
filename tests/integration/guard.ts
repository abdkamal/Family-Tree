// حارس مشترك لاختبارات التكامل: تمسح بيانات القاعدة، فلا تعمل إلا بموافقة صريحة
// (RUN_DB_TESTS=1) وعلى قاعدة محلية أو حاوية الاختبار (ci-db) واسمها يحتوي "test".
export const dbTestsAllowed =
  process.env.RUN_DB_TESTS === "1" &&
  /^postgres(ql)?:\/\/[^@/]*@(127\.0\.0\.1|localhost|family-test-db|ci-db)(:\d+)?\/[a-z0-9_]*test[a-z0-9_]*(\?|$)/i.test(
    process.env.DATABASE_URL ?? "",
  );
