import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import {
  login,
  logout,
  node,
  expectNode,
  openPerson,
  openAddNew,
  openAddFromDrawer,
  submitForm,
  closeOverlays,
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
const VIEWER_USER = "viewer1";
const VIEWER_PASS = "viewer-e2e-pass";

async function ensureViewer(page: Page) {
  await page.goto("/users");
  await expect(page.getByRole("heading", { name: "المستخدمون والصلاحيات" })).toBeVisible();
  await expect(page.getByText("admin", { exact: true })).toBeVisible();
  if (await page.getByText(VIEWER_USER, { exact: true }).isVisible().catch(() => false)) return;
  await page.getByRole("button", { name: "مستخدم جديد" }).click();
  await page.getByLabel("اسم المستخدم").fill(VIEWER_USER);
  await page.getByLabel("كلمة المرور").fill(VIEWER_PASS);
  await page.selectOption("select", "VIEWER");
  await page.getByRole("button", { name: "إنشاء" }).click();
  await expect(page.getByText(VIEWER_USER, { exact: true })).toBeVisible({ timeout: 10000 });
}

async function shown(page: Page, displayName: string) {
  const fit = page.getByRole("button", { name: "ملاءمة العرض" });
  if (await fit.isVisible().catch(() => false)) {
    await fit.click({ timeout: 3000 }).catch(() => {});
  }
  // الملاءمة ترسم العقد المرئية بعد الحركة؛ الانتظار القصير يمنع إعادة إنشاء شخص موجود خارج الإطار.
  return node(page, displayName)
    .waitFor({ state: "visible", timeout: 3000 })
    .then(() => true)
    .catch(() => false);
}

test("سيناريو القبول — الأسماء المنظّمة والتعبئة التلقائية", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page, ADMIN_USER, ADMIN_PASS);

  const onboard = page.getByRole("button", { name: "إضافة الجد الأكبر" });
  // إعادة المحاولة ترى الشجرة التي أنشأها الفشل السابق؛ لا ننتظر زر البداية حتى ينتهي الوقت.
  await expect(onboard.or(node(page, GRAND))).toBeVisible({ timeout: 20000 });

  // 1) إضافة الجد الأكبر بالأجزاء الأربعة — فقط إن لم يُحفظ في محاولة سابقة
  if (await onboard.isVisible().catch(() => false)) {
    await onboard.click();
    await fillNameParts(page, {
      first: "مصطفى",
      father: "محمود",
      grand: "أحمد",
      family: "أبو عقول",
    });
    await submitForm(page);
  }
  await expectNode(page, GRAND);
  await page.screenshot({ path: `${SHOTS}/desktop-tree.png`, fullPage: true });

  const FATIMA = "فاطمة مصطفى محمود أبو عقول";
  const ALI_EDITED = "علي محمد محمود أبو عقول";

  // 2) إضافة ابن — التحقق من التعبئة التلقائية
  if (!(await shown(page, MOH))) {
    await openAddNew(page, GRAND, "ابن");
    await expect(page.locator("#fatherName")).toHaveValue("مصطفى");
    await expect(page.locator("#grandfatherName")).toHaveValue("محمود");
    await expect(page.locator("#familyName")).toHaveValue("أبو عقول");
    await page.screenshot({ path: `${SHOTS}/add-child-autofill.png` });
    await fillNameParts(page, { first: "محمد" });
    await submitForm(page);
  }
  await expectNode(page, MOH);

  // 3) الجيل الثالث — التعبئة التلقائية تتسلسل
  if (!(await shown(page, ALI)) && !(await shown(page, ALI_EDITED))) {
    await openAddNew(page, MOH, "ابن");
    await expect(page.locator("#fatherName")).toHaveValue("محمد");
    await expect(page.locator("#grandfatherName")).toHaveValue("مصطفى");
    await expect(page.locator("#familyName")).toHaveValue("أبو عقول");
    await fillNameParts(page, { first: "علي" });
    await submitForm(page);
  }

  // 4) إضافة ابنة للجد
  if (!(await shown(page, FATIMA))) {
    await openAddNew(page, GRAND, "ابنة");
    await fillNameParts(page, { first: "فاطمة" });
    await submitForm(page);
  }
  await expectNode(page, FATIMA);

  // 5) التفاصيل
  await openPerson(page, MOH);
  await page.screenshot({ path: `${SHOTS}/person-details.png` });

  // 6) إضافة زوجة (لا تظهر كعقدة)
  const wife = page.getByRole("button", { name: "سارة محمود النجار" });
  if (!(await wife.isVisible().catch(() => false))) {
    await openAddFromDrawer(page);
    await page.getByRole("button", { name: "زوجة", exact: true }).click();
    await page.getByRole("button", { name: "شخص جديد" }).click();
    await fillNameParts(page, { first: "سارة", father: "محمود", family: "النجار" });
    await submitForm(page);
    await openPerson(page, MOH);
  }
  await expect(wife).toBeVisible({ timeout: 10000 });
  await page.keyboard.press("Escape");
  await expect(
    page.locator('[data-testid="person-node"]', { hasText: "سارة" }),
  ).toHaveCount(0);

  // 7) تعديل جزء من الاسم ينعكس على الشجرة
  if (!(await shown(page, ALI_EDITED))) {
    await openPerson(page, ALI);
    await page.getByRole("button", { name: "تعديل" }).click();
    await page.locator("#grandfatherName").fill("محمود");
    await submitForm(page);
  }
  await expectNode(page, ALI_EDITED);
  await closeOverlays(page);

  // 8) البحث بجزء من الاسم
  await page.getByPlaceholder("ابحث عن شخص...").fill("أبو عقول");
  await expect(page.getByRole("button", { name: new RegExp(GRAND) })).toBeVisible({
    timeout: 10000,
  });

  // 9) الفلاتر
  await page.keyboard.press("Escape");
  await closeOverlays(page);
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "أنثى", exact: true }).click();
  await page.getByRole("button", { name: "المطابقون فقط" }).click();
  await page.screenshot({ path: `${SHOTS}/filters.png` });
  await page.locator('[aria-label="إغلاق"]').first().click();
  await expectNode(page, FATIMA);
  await expect(
    page.locator('[data-testid="person-node"]', { hasText: MOH }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "الفلاتر" }).click();
  await page.getByRole("button", { name: "إعادة تعيين الفلاتر" }).click();
  await page.locator('[aria-label="إغلاق"]').first().click();

  await ensureViewer(page);
  await logout(page);
});

test("المشاهد لا يعدّل ولا يرى الحقول الحسّاسة", async ({ page }) => {
  await login(page, ADMIN_USER, ADMIN_PASS);
  await ensureViewer(page);
  await logout(page);
  await login(page, VIEWER_USER, VIEWER_PASS);
  await expectNode(page, GRAND);
  await expect(page.getByTestId("node-add")).toHaveCount(0);
  await openPerson(page, MOH);
  await expect(page.getByRole("button", { name: "تعديل" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "أرشفة" })).toHaveCount(0);
  await expect(page.getByText("رقم الهوية")).toHaveCount(0);
  await logout(page);
});
