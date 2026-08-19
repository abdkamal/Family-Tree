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

export function node(page: Page, displayName: string) {
  return page
    .locator('[data-testid="person-node"]', { hasText: displayName })
    .first();
}

export async function expectNode(page: Page, displayName: string) {
  await expect(node(page, displayName)).toBeVisible({ timeout: 15000 });
}

export async function openPerson(page: Page, displayName: string) {
  await node(page, displayName).getByText(displayName).first().click();
  await expect(page.getByRole("heading", { name: displayName })).toBeVisible({
    timeout: 15000,
  });
}

/** يفتح نموذج "شخص جديد" عبر زر + على عقدة الأب لنوع محدّد (ابن/ابنة/...). */
export async function openAddNew(page: Page, parentName: string, kind: string) {
  await node(page, parentName).getByTestId("node-add").click({ force: true });
  await page.getByRole("button", { name: kind, exact: true }).click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await expect(page.getByLabel("الاسم", { exact: true })).toBeVisible({
    timeout: 10000,
  });
}

export async function fillNameParts(
  page: Page,
  parts: { first?: string; father?: string; grand?: string; family?: string },
) {
  if (parts.first !== undefined)
    await page.getByLabel("الاسم", { exact: true }).fill(parts.first);
  if (parts.father !== undefined)
    await page.getByLabel("الأب", { exact: true }).fill(parts.father);
  if (parts.grand !== undefined)
    await page.getByLabel("الجد", { exact: true }).fill(parts.grand);
  if (parts.family !== undefined)
    await page.getByLabel("العائلة", { exact: true }).fill(parts.family);
}
