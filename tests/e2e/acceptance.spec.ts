import { test, expect } from "@playwright/test";
import fs from "fs";
import {
  login,
  logout,
  node,
  expectNode,
  openPerson,
  addNewViaNode,
  ADMIN_USER,
  ADMIN_PASS,
} from "./helpers";

const SHOTS = "docs/screenshots";
test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

test("سيناريو القبول الكامل — المدير", async ({ page }) => {
  // 1) تسجيل الدخول
  await login(page, ADMIN_USER, ADMIN_PASS);

  // 2) Onboarding: إضافة الجد الأكبر
  await page.getByRole("button", { name: "إضافة الجد الأكبر" }).click();
  await page.getByLabel("الاسم الكامل").fill("مصطفى أحمد");
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, "مصطفى أحمد");

  // 4-6) إضافة أبناء عبر زر +
  await addNewViaNode(page, "مصطفى أحمد", "ابن", "محمد مصطفى");
  await addNewViaNode(page, "مصطفى أحمد", "ابن", "أحمد مصطفى");
  await addNewViaNode(page, "مصطفى أحمد", "ابنة", "فاطمة مصطفى");

  await page.screenshot({ path: `${SHOTS}/desktop-tree.png`, fullPage: true });

  // 7-8) تفاصيل محمد + إضافة زوجة
  await openPerson(page, "محمد مصطفى");
  await page.screenshot({ path: `${SHOTS}/person-details.png` });
  await page.getByRole("button", { name: "إضافة" }).click();
  await page.getByRole("button", { name: "زوجة", exact: true }).click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await page.getByLabel("الاسم الكامل").fill("سارة محمود");
  await page.getByRole("button", { name: "إضافة" }).click();

  // 9) سارة تظهر في تفاصيل محمد
  await openPerson(page, "محمد مصطفى");
  await expect(page.getByRole("button", { name: "سارة محمود" })).toBeVisible({
    timeout: 10000,
  });

  // 10) سارة لا تظهر كعقدة في الشجرة
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-testid="person-node"]', { hasText: "سارة محمود" })).toHaveCount(0);

  // 11-12) إضافة طفلين لمحمد والتحقق من العدد
  await addNewViaNode(page, "محمد مصطفى", "ابن", "علي محمد");
  await addNewViaNode(page, "محمد مصطفى", "ابن", "عمر محمد");
  await openPerson(page, "محمد مصطفى");
  await expect(page.getByText("الأبناء: 2")).toBeVisible({ timeout: 10000 });
  await page.keyboard.press("Escape");

  // 20-23) الفلاتر: إناث فقط (وضع المطابقون فقط)
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "أنثى", exact: true }).click();
  await page.getByRole("button", { name: "المطابقون فقط" }).click();
  await page.screenshot({ path: `${SHOTS}/filters.png` });
  // إغلاق اللوحة
  await page.locator('[aria-label="إغلاق"]').first().click();
  // فاطمة أنثى تظهر، محمد ذكر يختفي
  await expectNode(page, "فاطمة مصطفى");
  await expect(page.locator('[data-testid="person-node"]', { hasText: "محمد مصطفى" })).toHaveCount(0);
  // إعادة تعيين
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "إعادة تعيين الفلاتر" }).click();
  await page.locator('[aria-label="إغلاق"]').first().click();
  await expectNode(page, "محمد مصطفى");

  // 24-26) طي/توسيع + التركيز عبر البحث
  await page.getByPlaceholder("ابحث عن شخص...").fill("فاطمة");
  await page.getByRole("button", { name: /فاطمة مصطفى/ }).first().click();
  await expectNode(page, "فاطمة مصطفى");

  // إنشاء مستخدم مشاهد للاختبار اللاحق
  await page.goto("/users");
  await page.getByRole("button", { name: "مستخدم جديد" }).click();
  await page.getByLabel("اسم المستخدم").fill("viewer1");
  await page.getByLabel("كلمة المرور").fill("viewer-e2e-pass");
  await page.selectOption("select", "VIEWER");
  await page.getByRole("button", { name: "إنشاء" }).click();
  await expect(page.getByText("viewer1")).toBeVisible({ timeout: 10000 });

  await logout(page);
});

test("المشاهد لا يعدّل ولا يرى الحقول الحسّاسة", async ({ page }) => {
  await login(page, "viewer1", "viewer-e2e-pass");
  await expectNode(page, "مصطفى أحمد");

  // لا توجد أزرار إضافة على العقد للمشاهد
  await expect(page.getByTestId("node-add")).toHaveCount(0);

  // فتح التفاصيل: لا زر تعديل/أرشفة
  await openPerson(page, "محمد مصطفى");
  await expect(page.getByRole("button", { name: "تعديل" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "أرشفة" })).toHaveCount(0);
  // لا يظهر صف رقم الهوية
  await expect(page.getByText("رقم الهوية")).toHaveCount(0);

  await logout(page);
});
