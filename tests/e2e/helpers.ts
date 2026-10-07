import { type Page, expect } from "@playwright/test";

export const ADMIN_USER = process.env.E2E_ADMIN_USER || "admin";
export const ADMIN_PASS = process.env.E2E_ADMIN_PASS || "admin-e2e-password";

export async function login(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("اسم المستخدم").fill(username);
  await page.getByLabel("كلمة المرور").fill(password);
  await page.getByRole("button", { name: "تسجيل الدخول" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), {
    timeout: 15000,
  });
}

export async function logout(page: Page) {
  await closeOverlays(page);
  // زر الخروج يطلب تأكيدًا (window.confirm)؛ Playwright يرفض الحوارات افتراضيًا
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "تسجيل الخروج" }).click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
}

export function node(page: Page, displayName: string) {
  return page
    .locator('[data-testid="person-node"]', { hasText: displayName })
    .first();
}

export async function expectNode(page: Page, displayName: string) {
  // React Flow يرسم العقد خارج الإطار مخفية؛ أعد ملاءمة العرض قبل التحقق.
  const target = node(page, displayName);
  if (!(await target.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "ملاءمة العرض" }).click().catch(() => {});
    await page.waitForTimeout(700);
  }
  await expect(target).toBeVisible({ timeout: 15000 });
}

/** يغلق أي حوار/لوحة مفتوحة (drawer/modal) لتفادي اعتراض خلفيتها. */
export async function closeOverlays(page: Page) {
  for (let i = 0; i < 5; i++) {
    if ((await page.locator('[role="dialog"]').count()) === 0) return;
    const close = page.getByRole("button", { name: "إغلاق" }).first();
    if (await close.isVisible().catch(() => false)) {
      await close.click({ force: true }).catch(() => {});
    } else {
      await page.keyboard.press("Escape");
    }
    await page.waitForTimeout(250);
  }
}

export async function openPerson(page: Page, displayName: string) {
  await closeOverlays(page);
  await page.getByRole("button", { name: "ملاءمة العرض" }).click();
  await page.waitForTimeout(700);
  await node(page, displayName).getByText(displayName).first().click();
  await expect(page.getByRole("heading", { name: displayName })).toBeVisible({
    timeout: 15000,
  });
}

/** يفتح نموذج "شخص جديد" عبر زر + على عقدة الأب لنوع محدّد (ابن/ابنة/...). */
export async function openAddNew(page: Page, parentName: string, kind: string) {
  await closeOverlays(page);
  // ملاءمة العرض أولًا حتى تكون العقدة المستهدفة داخل الإطار (المكوّن يرسم المرئي فقط)
  await page.getByRole("button", { name: "ملاءمة العرض" }).click();
  await page.waitForTimeout(700);
  await node(page, parentName).getByTestId("node-add").click({ force: true });
  await page.getByRole("button", { name: kind, exact: true }).click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await expect(page.locator("#firstName")).toBeVisible({ timeout: 10000 });
}

/** يضغط زر إرسال النموذج المفتوح (مقيّد بالـform لتجنّب تعارض أزرار + على العقد). */
export async function submitForm(page: Page) {
  await page.locator('form button[type="submit"]').click();
}

/** يفتح حوار العلاقات من داخل لوحة التفاصيل (drawer) عبر زر "إضافة". */
export async function openAddFromDrawer(page: Page) {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "إضافة", exact: true })
    .click();
}

export async function fillNameParts(
  page: Page,
  parts: { first?: string; father?: string; grand?: string; family?: string },
) {
  if (parts.first !== undefined) await page.locator("#firstName").fill(parts.first);
  if (parts.father !== undefined)
    await page.locator("#fatherName").fill(parts.father);
  if (parts.grand !== undefined)
    await page.locator("#grandfatherName").fill(parts.grand);
  if (parts.family !== undefined)
    await page.locator("#familyName").fill(parts.family);
}
