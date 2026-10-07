import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    globals: true,
    // الافتراضي: اختبارات الوحدة فقط. التكامل يمسح بيانات قاعدة حقيقية إن أُسيء توجيهه،
    // فيُشغَّل صراحةً عبر `npm run test:integration` (الذي يمرّر المسار).
    include: ["tests/unit/**/*.test.ts"],
    testTimeout: 20000,
  },
});
