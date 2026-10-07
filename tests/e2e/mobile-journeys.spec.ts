import { test, expect, type Page } from "@playwright/test";
import { login, ADMIN_USER, ADMIN_PASS, closeOverlays } from "./helpers";

/**
 * هيكل رحلات الهاتف (.review/PRODUCT-PLAN.md §6). يعمل على مشروعي Playwright
 * `mobile` (Pixel 7) و`mobile-iphone-se` ضد خادم تطوير بقاعدة مبذورة (E2E_BASE_URL).
 * الرحلات التي تحتاج بيانات/ملفات خاصة معلّمة test.fixme حتى تُجهَّز الـfixtures.
 */

const VIEWER_USER = process.env.E2E_VIEWER_USER;
const VIEWER_PASS = process.env.E2E_VIEWER_PASS;

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

/** يفتح ورقة «المزيد» إن كانت أزرار الشريط الثانوية مخفية (الهاتف). */
async function openMore(page: Page) {
  await page.getByRole("button", { name: "المزيد من الأدوات" }).click();
  await expect(page.getByRole("dialog", { name: "المزيد من الأدوات" })).toBeVisible();
}

test.describe("mobile-navigation", () => {
  test("شريط الأدوات مضغوط ولا يغطي الشجرة، وقائمة المزيد تعمل", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await expect(page.getByRole("button", { name: "الفلاتر" })).toBeVisible();
    await expect(page.getByRole("button", { name: "المزيد من الأدوات" })).toBeVisible();
    // شريط الأدوات سطر أو سطران على الأكثر على 360–430px
    const toolbar = page.locator("div.pointer-events-none.absolute.inset-x-0.top-0").first();
    const box = await toolbar.boundingBox();
    expect(box?.height ?? 0).toBeLessThan(120);
    await noHorizontalScroll(page);
    await openMore(page);
    await expect(page.getByRole("button", { name: "ملاءمة العرض" })).toBeVisible();
    await closeOverlays(page);
  });

  test("بحث وتركيز على شخص", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    const search = page.getByRole("searchbox", { name: "ابحث عن شخص" });
    await search.fill("أ");
    // القائمة داخل صندوق البحث (relative max-w-xs) فقط. جذر الشجرة relative ويحتوي أزرار الشريط.
    const result = page.locator("div.relative.max-w-xs div.absolute button").first();
    await expect(result).toBeVisible();
    await result.click();
    await expect(page.getByRole("dialog").first()).toBeVisible();
  });
});

test.describe("mobile-users", () => {
  test("نافذة إنشاء مستخدم لا تفقد التركيز أثناء الكتابة", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await page.goto("/settings?tab=users");
    await page.getByRole("button", { name: /مستخدم جديد|إضافة مستخدم/ }).first().click();
    const username = page.locator("#nu");
    await username.click();
    await username.pressSequentially("viewer-mobile", { delay: 30 });
    await expect(username).toHaveValue("viewer-mobile");
    await expect(username).toBeFocused();
  });
  test.fixme("إنشاء مشاهد، إعادة كلمة مرور، تعطيل، دخول", async () => {});
});

test.describe("mobile-tree-edit", () => {
  test.fixme("إضافة أبناء/زوج، ربط/فك/إعادة ربط، تغيير أب/أم — دون فقد فرع", async () => {});
});

test.describe("mobile-grid", () => {
  test("محرر الصف يفتح كنافذة نموذج على الهاتف", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await page.goto("/data");
    const edit = page.getByRole("button", { name: "تعديل", exact: true }).first();
    if (await edit.isVisible().catch(() => false)) {
      await edit.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.locator("#firstName")).toBeVisible();
      await page.getByRole("button", { name: "إلغاء" }).click();
    }
    await noHorizontalScroll(page);
  });
});

test.describe("mobile-import", () => {
  test("صفحة الاستيراد قابلة للتمرير على الهاتف", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await page.goto("/import");
    await expect(page.getByRole("heading", { name: "استيراد البيانات" })).toBeVisible();
    await noHorizontalScroll(page);
  });
  test.fixme("XLSX/CSV، صفوف ملتبسة ومرفوضة، اعتماد وتقرير (يحتاج ملفات fixtures)", async () => {});
});

test.describe("mobile-archive", () => {
  test("الأرشيف يُمرَّر حتى آخر عنصر", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await page.goto("/archive");
    await expect(page.getByRole("heading", { name: "الأرشيف" })).toBeVisible();
    const scroller = page.locator("main > div").first();
    const canScroll = await scroller.evaluate((el) => getComputedStyle(el).overflowY);
    expect(["auto", "scroll"]).toContain(canScroll);
  });
});

test.describe("mobile-export", () => {
  test.fixme("تطابق العدد والنطاق، ملفات سليمة غير فارغة", async () => {});
});

test.describe("mobile-settings-backup", () => {
  test.fixme("إعدادات، استعادة في نسخة اختبار", async () => {});
});

test.describe("mobile-races", () => {
  test.fixme("ردود بترتيب معكوس لا تحفظ بيانات قديمة (route.fulfill متأخر)", async () => {});
});

test.describe("mobile-permissions", () => {
  test.skip(!VIEWER_USER || !VIEWER_PASS, "يحتاج E2E_VIEWER_USER/E2E_VIEWER_PASS");
  test("المشاهد لا يرى أدوات التعديل", async ({ page }) => {
    await login(page, VIEWER_USER ?? "", VIEWER_PASS ?? "");
    await expect(page.getByRole("button", { name: "المزيد من الأدوات" })).toBeVisible();
    await openMore(page);
    await expect(page.getByRole("button", { name: "تصدير النتائج" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "إضافة فرع مستقل" })).toHaveCount(0);
  });
});
