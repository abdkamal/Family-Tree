import { test, expect } from "@playwright/test";
import fs from "fs";
import {
  login,
  logout,
  expectNode,
  openPerson,
  openAddNew,
  fillNameParts,
  ADMIN_USER,
  ADMIN_PASS,
} from "./helpers";

const SHOTS = "docs/screenshots";
test.beforeAll(() => {
  fs.mkdirSync(SHOTS, { recursive: true });
});

const GRAND = "مصطفى محمود أحمد أبو عقول";
const MOH = "محمد مصطفى محمود أبو عقول";
const ALI = "علي محمد مصطفى أبو عقول";

test("سيناريو القبول — الأسماء المنظّمة والتعبئة التلقائية", async ({ page }) => {
  await login(page, ADMIN_USER, ADMIN_PASS);

  // 1) إضافة الجد الأكبر بالأجزاء الأربعة
  await page.getByRole("button", { name: "إضافة الجد الأكبر" }).click();
  await fillNameParts(page, {
    first: "مصطفى",
    father: "محمود",
    grand: "أحمد",
    family: "أبو عقول",
  });
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, GRAND);
  await page.screenshot({ path: `${SHOTS}/desktop-tree.png`, fullPage: true });

  // 2) إضافة ابن — التحقق من التعبئة التلقائية
  await openAddNew(page, GRAND, "ابن");
  await expect(page.getByLabel("الأب", { exact: true })).toHaveValue("مصطفى");
  await expect(page.getByLabel("الجد", { exact: true })).toHaveValue("محمود");
  await expect(page.getByLabel("العائلة", { exact: true })).toHaveValue("أبو عقول");
  await page.screenshot({ path: `${SHOTS}/add-child-autofill.png` });
  await fillNameParts(page, { first: "محمد" });
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, MOH);

  // 3) الجيل الثالث — التعبئة التلقائية تتسلسل
  await openAddNew(page, MOH, "ابن");
  await expect(page.getByLabel("الأب", { exact: true })).toHaveValue("محمد");
  await expect(page.getByLabel("الجد", { exact: true })).toHaveValue("مصطفى");
  await expect(page.getByLabel("العائلة", { exact: true })).toHaveValue("أبو عقول");
  await fillNameParts(page, { first: "علي" });
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, ALI);

  // 4) إضافة ابنة للجد
  await openAddNew(page, GRAND, "ابنة");
  await fillNameParts(page, { first: "فاطمة" });
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, "فاطمة مصطفى محمود أبو عقول");

  // 5) التفاصيل + أجزاء الاسم
  await openPerson(page, MOH);
  await expect(page.getByText("محمد", { exact: false }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/person-details.png` });

  // 6) إضافة زوجة (لا تظهر كعقدة)
  await page.getByRole("button", { name: "إضافة" }).click();
  await page.getByRole("button", { name: "زوجة", exact: true }).click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await fillNameParts(page, { first: "سارة", father: "محمود", family: "النجار" });
  await page.getByRole("button", { name: "إضافة" }).click();
  await openPerson(page, MOH);
  await expect(
    page.getByRole("button", { name: "سارة محمود النجار" }),
  ).toBeVisible({ timeout: 10000 });
  await page.keyboard.press("Escape");
  await expect(
    page.locator('[data-testid="person-node"]', { hasText: "سارة" }),
  ).toHaveCount(0);

  // 7) تعديل جزء من الاسم ينعكس على الشجرة
  await openPerson(page, ALI);
  await page.getByRole("button", { name: "تعديل" }).click();
  await page.getByLabel("الجد", { exact: true }).fill("محمود");
  await page.getByRole("button", { name: "حفظ التعديلات" }).click();
  await expectNode(page, "علي محمد محمود أبو عقول");

  // 8) البحث بجزء من الاسم
  await page.getByPlaceholder("ابحث عن شخص...").fill("أبو عقول");
  await expect(page.getByRole("button", { name: new RegExp(GRAND) })).toBeVisible({
    timeout: 10000,
  });

  // 9) الفلاتر
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "أنثى", exact: true }).click();
  await page.getByRole("button", { name: "المطابقون فقط" }).click();
  await page.screenshot({ path: `${SHOTS}/filters.png` });
  await page.locator('[aria-label="إغلاق"]').first().click();
  await expectNode(page, "فاطمة مصطفى محمود أبو عقول");
  await expect(
    page.locator('[data-testid="person-node"]', { hasText: MOH }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "إعادة تعيين الفلاتر" }).click();
  await page.locator('[aria-label="إغلاق"]').first().click();

  // 10) إنشاء مشاهد للاختبار التالي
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
  await expectNode(page, GRAND);
  await expect(page.getByTestId("node-add")).toHaveCount(0);
  await openPerson(page, MOH);
  await expect(page.getByRole("button", { name: "تعديل" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "أرشفة" })).toHaveCount(0);
  await expect(page.getByText("رقم الهوية")).toHaveCount(0);
  await logout(page);
});
