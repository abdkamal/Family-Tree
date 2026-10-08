import { type Page, expect } from "@playwright/test";

export const ADMIN_USER = process.env.E2E_ADMIN_USER || "admin";
export const ADMIN_PASS = process.env.E2E_ADMIN_PASS || "admin-e2e-password";
export const VIEWER_USER = "viewer1";
export const VIEWER_PASS = "viewer-e2e-pass";

/** اسم المستخدم الظاهر في الترويسة، حتى لو أُخفي النص على الشاشة الضيقة. */
async function currentUsername(page: Page): Promise<string | null> {
  if (page.url() === "about:blank") await page.goto("/");
  if (new URL(page.url()).pathname.startsWith("/login")) return null;
  const text = await page
    .locator("header span.hidden")
    .first()
    .textContent({ timeout: 8000 })
    .catch(() => "");
  const name = (text ?? "").replace(/\(مدير\)/g, "").replace(/\s+/g, " ").trim();
  return name || null;
}

export async function login(page: Page, username: string, password: string) {
  const current = await currentUsername(page);
  if (current === username) return;
  if (current) await logout(page);
  await page.goto("/login");
  const user = page.getByLabel("اسم المستخدم");
  const pass = page.getByLabel("كلمة المرور");
  const submit = page.getByRole("button", { name: "تسجيل الدخول" });
  await expect(submit).toBeEnabled();

  // الحقول محكومة بـ React: إن وُجِد التعبئة قبل اكتمال الترطيب تُمسح ويبقى النموذج على /login.
  async function submitLogin() {
    await user.fill(username);
    await pass.fill(password);
    await expect(user).toHaveValue(username);
    await submit.click();
  }

  await submitLogin();
  try {
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });
  } catch (err) {
    if (!page.url().includes("/login")) throw err;
    const message = (await page.getByRole("alert").textContent().catch(() => "")) ?? "";
    if (message.includes("محاولات كثيرة") || page.url().includes("error=rate")) throw err;
    await submitLogin();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 15000 });
  }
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

async function fitIfHidden(page: Page, target: ReturnType<typeof node>) {
  if (await target.isVisible().catch(() => false)) return;
  await closeOverlays(page);
  const fit = page.getByRole("button", { name: "ملاءمة العرض" });
  // نقرة بلا مهلة تنتظر مهلة الاختبار كلها إن اعترضتها خلفية لوحة لم تُغلق.
  if (await fit.isVisible().catch(() => false)) await fit.click({ timeout: 5000 }).catch(() => fit.click({ force: true, timeout: 5000 }));
  await expect(target).toBeVisible({ timeout: 15000 });
}

export async function expectNode(page: Page, displayName: string) {
  // React Flow يرسم العقد خارج الإطار مخفية؛ أعد ملاءمة العرض قبل التحقق.
  const target = node(page, displayName);
  await fitIfHidden(page, target);
  await expect(target).toBeVisible({ timeout: 15000 });
}

/** عدد الحوارات خلال مهلة قصيرة. العدّ ينتظر أي تنقّل معلّق، فلا يجوز أن يستهلك مهلة الاختبار كلها. */
async function dialogCount(page: Page): Promise<number> {
  const dialogs = page.locator('[role="dialog"]');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<number>((resolve) => {
    timer = setTimeout(() => resolve(-1), 2000);
  });
  const count = await Promise.race([dialogs.count().catch(() => -1), timeout]);
  clearTimeout(timer);
  return count;
}

/** يغلق أي حوار/لوحة مفتوحة (drawer/modal) لتفادي اعتراض خلفيتها. */
export async function closeOverlays(page: Page) {
  for (let i = 0; i < 5; i++) {
    const count = await dialogCount(page);
    if (count === 0) return;
    // الصفحة لا تجيب (تنقّل عالق). الإغلاق لن ينجح، وإعادة المحاولة تُحرق مهلة الاختبار.
    if (count < 0) return;
    const close = page.getByRole("button", { name: "إغلاق", exact: true }).first();
    if (await close.isVisible().catch(() => false)) {
      // الزر يختفي أثناء النقرة إذا أُغلق الحوار؛ مهلة قصيرة تمنع انتظار مهلة الاختبار.
      await close.click({ force: true, timeout: 2000 }).catch(() => {});
    } else {
      await page.keyboard.press("Escape").catch(() => {});
    }
    await expect(page.locator('[role="dialog"]')).toHaveCount(0, { timeout: 1500 }).catch(() => {});
  }
}

export async function openPerson(page: Page, displayName: string) {
  await closeOverlays(page);
  const target = node(page, displayName);
  await fitIfHidden(page, target);
  await target.getByText(displayName).first().click();
  await expect(page.getByRole("heading", { name: displayName })).toBeVisible({
    timeout: 15000,
  });
}

/** يفتح نموذج "شخص جديد" عبر زر + على عقدة الأب لنوع محدّد (ابن/ابنة/...). */
export async function openAddNew(page: Page, parentName: string, kind: string) {
  await closeOverlays(page);
  // ملاءمة العرض أولًا حتى تكون العقدة المستهدفة داخل الإطار (المكوّن يرسم المرئي فقط)
  // الشجرة تعيد الملاءمة عند تغيّر البيانات (اختبارات متوازية على القاعدة نفسها)، فقد تتحرك
  // العقدة لحظة النقر فلا تُفتح القائمة. نعيد المحاولة بدل انتظار مهلة الاختبار كلها.
  const target = node(page, parentName);
  const kindButton = page.getByRole("button", { name: kind, exact: true });
  for (let attempt = 1; ; attempt++) {
    await closeOverlays(page);
    await fitIfHidden(page, target);
    // حدث مباشر على زر هذه العقدة: النقر بالإحداثيات قد يصيب منطقة اللمس الموسّعة لعقدة مجاورة.
    await target.getByTestId("node-add").dispatchEvent("click");
    const opened = await kindButton.waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
    if (opened) break;
    if (attempt >= 4) await expect(kindButton).toBeVisible({ timeout: 1000 });
  }
  await kindButton.click();
  await page.getByRole("button", { name: "شخص جديد" }).click();
  await expect(page.locator("#firstName")).toBeVisible({ timeout: 10000 });
}

/** يضغط زر إرسال النموذج المفتوح (مقيّد بالـform لتجنّب تعارض أزرار + على العقد). */
export async function submitForm(page: Page) {
  const submit = page.locator('form button[type="submit"]').last();
  await submit.click({ timeout: 15000 });
  // لا نبحث عن العقدة قبل أن يُغلق النموذج، وإلا تُغلق النافذة في منتصف الحفظ.
  await expect(submit).toBeHidden({ timeout: 20000 });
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
