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
  await page.getByRole("button", { name: "تسجيل الخروج" }).click();
  await page.waitForURL(/\/login/, { timeout: 15000 });
}

export function node(page: Page, name: string) {
  return page.locator('[data-testid="person-node"]', { hasText: name }).first();
}

export async function expectNode(page: Page, name: string) {
  await expect(node(page, name)).toBeVisible({ timeout: 15000 });
}

export async function openPerson(page: Page, name: string) {
  await node(page, name).getByText(name).first().click();
  // ينتظر ظهور اللوحة الجانبية (عنوان الاسم)
  await expect(page.getByRole("heading", { name })).toBeVisible({
    timeout: 15000,
  });
}

/** يضيف شخصًا جديدًا عبر زر + على عقدة والد. kind: ابن | ابنة | زوجة | زوج ... */
export async function addNewViaNode(
  page: Page,
  parentName: string,
  kind: string,
  childName: string,
) {
  await node(page, parentName).getByTestId("node-add").click({ force: true });
  await page.getByRole("button", { name: kind, exact: true }).click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await page.getByLabel("الاسم الكامل").fill(childName);
  await page.getByRole("button", { name: "إضافة" }).click();
  await expectNode(page, childName);
}
