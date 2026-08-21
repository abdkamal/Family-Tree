import { test, expect } from "@playwright/test";
import { login, openPerson, closeOverlays, ADMIN_USER, ADMIN_PASS } from "./helpers";

// يعتمد على بيانات acceptance.spec (تعمل قبله): الجد الأكبر مصطفى وأبناؤه.
const GRAND = "مصطفى محمود أحمد أبو عقول";

test.describe("ميزات v1.1.0", () => {
  test("الكنية التلقائية تظهر في التفاصيل (أبو + الابن الأكبر)", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await openPerson(page, GRAND);
    // الابن الأكبر لمصطفى هو محمد ⇒ الكنية أبو محمد
    await expect(page.getByRole("complementary").getByText("أبو محمد", { exact: true })).toBeVisible({
      timeout: 10000,
    });
  });

  test("عرض الذرية ثم العودة إلى الشجرة الكاملة", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await openPerson(page, GRAND);
    await page.getByRole("button", { name: "عرض ذريته" }).click();
    await closeOverlays(page); // إغلاق لوحة التفاصيل لكشف شريط التنقّل
    const back = page.getByRole("button", { name: "العودة إلى الشجرة الكاملة" });
    await expect(back).toBeVisible({ timeout: 10000 });
    await back.click();
    await expect(back).toHaveCount(0);
  });
});
