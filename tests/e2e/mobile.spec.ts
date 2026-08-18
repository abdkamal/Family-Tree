import { test, expect } from "@playwright/test";
import fs from "fs";
import { login, expectNode, ADMIN_USER, ADMIN_PASS } from "./helpers";

const SHOTS = "docs/screenshots";
test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test("واجهة الهاتف تعمل — تسجيل الدخول وعرض الشجرة", async ({ page }) => {
  await login(page, ADMIN_USER, ADMIN_PASS);
  // إن كانت القاعدة فارغة (رتّبت المشاريع بشكل مختلف)، أنشئ الجذر
  const onboarding = page.getByRole("button", { name: "إضافة الجد الأكبر" });
  if (await onboarding.isVisible().catch(() => false)) {
    await onboarding.click();
    await page.getByLabel("الاسم الكامل").fill("مصطفى أحمد");
    await page.getByRole("button", { name: "إضافة" }).click();
  }
  await expectNode(page, "مصطفى أحمد");
  await page.screenshot({ path: `${SHOTS}/mobile-tree.png`, fullPage: true });

  // فتح التفاصيل كـ Bottom Sheet
  await page
    .locator('[data-testid="person-node"]', { hasText: "مصطفى أحمد" })
    .first()
    .getByText("مصطفى أحمد")
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "مصطفى أحمد" })).toBeVisible({
    timeout: 15000,
  });
});
