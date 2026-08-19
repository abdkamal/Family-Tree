import { test, expect } from "@playwright/test";
import fs from "fs";
import {
  login,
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
  await page.waitForLoadState("networkidle").catch(() => {});

  const onboarding = page.getByRole("button", { name: "إضافة الجد الأكبر" });
  const firstNode = page.locator('[data-testid="person-node"]').first();

  // ننتظر استقرار الصفحة: إمّا onboarding (قاعدة فارغة) أو ظهور عقدة
  await Promise.race([
    onboarding.waitFor({ state: "visible", timeout: 20000 }).catch(() => {}),
    firstNode.waitFor({ state: "visible", timeout: 20000 }).catch(() => {}),
  ]);

  let target: string;
  if (await onboarding.isVisible().catch(() => false)) {
    await onboarding.click();
    await fillNameParts(page, { first: "مصطفى", family: "أبو عقول" });
    await submitForm(page);
    target = "مصطفى أبو عقول";
    await expect(
      page.locator('[data-testid="person-node"]', { hasText: target }).first(),
    ).toBeVisible({ timeout: 15000 });
  } else {
    // قاعدة مأهولة: استخدم اسم أول عقدة ظاهرة
    await expect(firstNode).toBeVisible({ timeout: 15000 });
    target = (await firstNode.getAttribute("data-person-name")) ?? "";
    expect(target.length).toBeGreaterThan(0);
  }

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
