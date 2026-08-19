import { test, expect } from "@playwright/test";
import fs from "fs";
import {
  login,
  expectNode,
  fillNameParts,
  submitForm,
  ADMIN_USER,
  ADMIN_PASS,
} from "./helpers";

const SHOTS = "docs/screenshots";
test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test("واجهة الهاتف تعمل — تسجيل الدخول وعرض الشجرة", async ({ page }) => {
  await login(page, ADMIN_USER, ADMIN_PASS);

  // إن كانت القاعدة فارغة أنشئ جذرًا، وإلا استخدم الموجود من اختبار سطح المكتب
  let target = "مصطفى محمود أحمد أبو عقول";
  const onboarding = page.getByRole("button", { name: "إضافة الجد الأكبر" });
  if (await onboarding.isVisible().catch(() => false)) {
    await onboarding.click();
    await fillNameParts(page, { first: "مصطفى", family: "أبو عقول" });
    await submitForm(page);
    target = "مصطفى أبو عقول";
  }
  await expectNode(page, target);
  await page.screenshot({ path: `${SHOTS}/mobile-tree.png`, fullPage: true });

  // فتح التفاصيل كـ Bottom Sheet
  await page
    .locator('[data-testid="person-node"]', { hasText: target })
    .first()
    .getByText(target)
    .first()
    .click();
  await expect(page.getByRole("heading", { name: target })).toBeVisible({
    timeout: 15000,
  });
  await page.screenshot({ path: `${SHOTS}/mobile-details.png` });
});
