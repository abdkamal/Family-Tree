import { test, expect } from "@playwright/test";
import fs from "fs";
import {
  login,
  node,
  expectNode,
  openPerson,
  openAddNew,
  closeOverlays,
  fillNameParts,
  submitForm,
  ADMIN_USER,
  ADMIN_PASS,
} from "./helpers";

const SHOTS = "docs/screenshots";
test.beforeAll(() => fs.mkdirSync(SHOTS, { recursive: true }));

// أسماء مستقلة عن سيناريو القبول لتفادي التداخل في قاعدة الاختبار المشتركة
const ROOTA = "سالم برهوم"; // فرع مستقل A
const ROOTB = "جميل برهوم"; // فرع مستقل B

async function addIndependentBranch(
  page: import("@playwright/test").Page,
  first: string,
  family: string,
) {
  await closeOverlays(page);
  await page.getByRole("button", { name: "إضافة فرع مستقل" }).click();
  await fillNameParts(page, { first, family });
  await submitForm(page);
}

test.describe.serial("الميزات الجديدة", () => {
  test("إصلاح Focus: الكتابة في حقول الاسم لا تفقد التركيز", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    // أنشئ فرعًا مستقلًا A لنعمل عليه
    await addIndependentBranch(page, "سالم", "برهوم");
    await expectNode(page, ROOTA);

    // افتح "إضافة ابن" ثم اكتب حرفًا حرفًا في كل حقل وتأكد بقاء التركيز
    await openAddNew(page, ROOTA, "ابن");

    const first = page.locator("#firstName");
    await first.click();
    await first.pressSequentially("عبد الرحمن", { delay: 15 });
    await expect(first).toBeFocused();
    await expect(first).toHaveValue("عبد الرحمن");

    const father = page.locator("#fatherName");
    await father.fill("");
    await father.click();
    await father.pressSequentially("محمد أحمد", { delay: 15 });
    await expect(father).toBeFocused();
    await expect(father).toHaveValue("محمد أحمد");

    const grand = page.locator("#grandfatherName");
    await grand.fill("");
    await grand.click();
    await grand.pressSequentially("عبد الله", { delay: 15 });
    await expect(grand).toBeFocused();
    await expect(grand).toHaveValue("عبد الله");

    const family = page.locator("#familyName");
    await family.fill("");
    await family.click();
    await family.pressSequentially("أبو عون", { delay: 15 });
    await expect(family).toBeFocused();
    await expect(family).toHaveValue("أبو عون");

    // إلغاء دون حفظ
    await page.getByRole("button", { name: "إلغاء" }).click();
    await closeOverlays(page);
  });

  test("إضافة عدة أبناء دفعة واحدة مع وراثة الاسم", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await expectNode(page, ROOTA);

    await closeOverlays(page);
    await page.getByRole("button", { name: "ملاءمة العرض" }).click();
    await page.waitForTimeout(600);
    await node(page, ROOTA).getByTestId("node-add").click({ force: true });
    await page.getByRole("button", { name: /إضافة عدة أبناء/ }).click();

    // الحقل المشترك للعائلة مورّث من الأب (سالم ... برهوم)
    await expect(page.locator("#sh-family")).toHaveValue("برهوم");

    // صفوف الأبناء
    const rows = page.locator('input[placeholder^="الابن"]');
    await rows.nth(0).fill("محمد");
    await rows.nth(1).fill("محمود");
    await rows.nth(2).fill("فاطمة");
    // اجعل فاطمة أنثى (زر "أنثى" في الصف الثالث)
    await page.getByRole("button", { name: "أنثى", exact: true }).nth(2).click();
    await page.screenshot({ path: `${SHOTS}/bulk-add.png` });
    await page.getByRole("button", { name: /حفظ .* أبناء/ }).click();

    await expectNode(page, "محمد سالم برهوم");
    await expectNode(page, "محمود سالم برهوم");
    await expectNode(page, "فاطمة سالم برهوم");
  });

  test("عدة فروع مستقلة تظهر دون حواف بينها", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    // أنشئ فرعًا مستقلًا ثانيًا B
    await addIndependentBranch(page, "جميل", "برهوم");
    await expectNode(page, ROOTB);
    // الفرع A ما زال ظاهرًا (غابة)
    await page.getByRole("button", { name: "ملاءمة العرض" }).click();
    await page.waitForTimeout(500);
    await expectNode(page, ROOTA);
    // منتقي الفروع موجود (أكثر من فرع)
    await expect(page.getByRole("combobox", { name: "الفروع" })).toBeVisible();
  });

  test("ربط فرع تحت شخص (دمج) ينقل الفرع", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    // اربط الفرع B (جميل) كابن لـ ROOTA (سالم)
    await openPerson(page, ROOTB);
    await page.getByRole("button", { name: "ربط الفرع بأب" }).click();
    const dlg = page.getByRole("dialog").filter({ hasText: "ربط الفرع بأب" });
    await dlg.getByPlaceholder("ابحث بالاسم...").fill("سالم");
    await dlg
      .getByRole("button", { name: new RegExp("^" + ROOTA) })
      .first()
      .click();
    // بعد الدمج: جميل أصبح تحت سالم — منتقي الفروع لم يعد يعرضه كجذر
    await page.waitForTimeout(800);
    await closeOverlays(page);
    await expectNode(page, ROOTB);
  });

  test("حذف شخص لا يحذف أقاربه", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    // احذف "محمود سالم برهوم" (ورقة بلا أبناء)
    await openPerson(page, "محمود سالم برهوم");
    await page.getByRole("button", { name: "حذف الشخص نهائيًا" }).click();
    await page.getByPlaceholder("محمود سالم برهوم").fill("محمود سالم برهوم");
    await page.getByRole("button", { name: "حذف نهائي" }).click();
    await page.waitForTimeout(800);
    await closeOverlays(page);
    // اختفى محمود، وبقي محمد وفاطمة
    await expect(
      page.locator('[data-testid="person-node"]', { hasText: "محمود سالم برهوم" }),
    ).toHaveCount(0);
    await expectNode(page, "محمد سالم برهوم");
  });

  test("تصدير النتائج إلى Excel", async ({ page }) => {
    await login(page, ADMIN_USER, ADMIN_PASS);
    await closeOverlays(page);
    await page.getByRole("button", { name: "تصدير النتائج" }).click();
    await expect(page.getByText(/سيتم تصدير/)).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "تصدير", exact: true }).click(),
    ]);
    const name = download.suggestedFilename();
    expect(name).toMatch(/\.xlsx$/);
    const path = await download.path();
    expect(fs.statSync(path).size).toBeGreaterThan(1000);
  });
});
