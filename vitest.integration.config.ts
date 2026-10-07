import { defineConfig } from "vitest/config";
import { fileURLToPath } from "url";

// اختبارات التكامل تحتاج قاعدة بيانات اختبار معزولة (راجع الحراس داخل كل ملف).
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    globals: true,
    include: ["tests/integration/**/*.test.ts"],
    // الملفات تمسح نفس قاعدة الاختبار؛ التشغيل المتوازي يُسقط بعضها بعضًا.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
