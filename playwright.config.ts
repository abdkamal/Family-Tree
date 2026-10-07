import { defineConfig, devices } from "@playwright/test";

const BASE_URL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 1,
  // React Flow layout and screenshots on the isolated CI container can exceed a minute.
  timeout: 120000,
  expect: { timeout: 10000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: BASE_URL,
    // جلسة المدير من globalSetup (دخول واحد لكل دور) حتى لا يبلغ حد الدخول 10/دقيقة.
    storageState: "tests/e2e/.auth/admin.json",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    locale: "ar",
  },
  projects: [
    {
      name: "desktop",
      testMatch: /(acceptance|features|v11|family-form|data-health)\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 900 } },
    },
    {
      name: "mobile",
      testMatch: /(mobile(-journeys)?|family-form|data-health)\.spec\.ts/,
      use: { ...devices["Pixel 7"] },
    },
    // WebKit (iPhone SE) اختياري: صورة Dockerfile.playwright لا تثبّته. للتشغيل:
    //   npx playwright install webkit && E2E_WEBKIT=1 npx playwright test --project=mobile-iphone-se
    ...(process.env.E2E_WEBKIT === "1"
      ? [
          {
            name: "mobile-iphone-se",
            testMatch: /(mobile(-journeys)?|family-form|data-health)\.spec\.ts/,
            use: { ...devices["iPhone SE"] },
          },
        ]
      : []),
    // تدقيق بصري منفصل: لا يدخل مشاريع e2e العادية، ولا يُشغَّل إلا مع E2E_AUDIT=1.
    ...(process.env.E2E_AUDIT === "1"
      ? [
          {
            name: "audit",
            testMatch: /visual-audit\.spec\.ts/,
            retries: 0,
            timeout: 45 * 60 * 1000,
            use: {
              ...devices["Desktop Chrome"],
              viewport: { width: 1366, height: 900 },
            },
          },
        ]
      : []),
  ],
});
