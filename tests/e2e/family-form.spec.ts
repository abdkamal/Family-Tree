import { expect, test } from "@playwright/test";
import { ADMIN_PASS, ADMIN_USER, login } from "./helpers";

test("نموذج العائلة: تحقق وتعديل واعتماد", async ({ page, browser }) => {
  const stamp = Date.now().toString().slice(-8);
  const nationalId = `8${stamp}`;
  const childName = `وليد${stamp}`;
  await login(page, ADMIN_USER, ADMIN_PASS);

  const created = await page.request.post("/api/v1/people", {
    data: {
      firstName: `نموذج${stamp}`,
      gender: "MALE",
      lifeStatus: "ALIVE",
      nationalId,
      birthDate: "1990-06-15",
      motherName: "فاطمة",
      phone: "0590000000",
    },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = (await created.json()) as { id: string };

  await page.goto("/settings?tab=form");
  await expect(page.getByText(/النموذج (مفتوح|مغلق)/)).toBeVisible();
  const openButton = page.getByRole("button", { name: "فتح النموذج" });
  if (await openButton.isVisible()) await openButton.click();
  await expect(page.getByText("النموذج مفتوح")).toBeVisible();

  const guest = await browser.newContext();
  const form = await guest.newPage();
  await form.goto("/update");
  await form.getByLabel("رقم الهوية").fill(nationalId);
  await form.getByLabel("يوم تاريخ الميلاد").selectOption("15");
  await form.getByLabel("شهر تاريخ الميلاد").selectOption("6");
  await form.getByLabel("سنة تاريخ الميلاد").selectOption("1990");
  await form.getByLabel("اسم الأم").fill("فاطمة");
  await form.getByRole("button", { name: "تحقق" }).click();
  await expect(form.getByRole("heading", { name: "بياناتي" })).toBeVisible();

  await form.locator("#phone").fill("0591111111");
  await form.getByRole("button", { name: "إضافة ابن أو ابنة" }).click();
  await form.locator("#childFirstName").fill(childName);
  await form.getByRole("button", { name: "مراجعة التغييرات" }).click();
  await expect(form.getByRole("heading", { name: "راجع التغييرات" })).toBeVisible();
  await form.getByRole("button", { name: "إرسال الطلب" }).click();
  await expect(form.getByText("وصل طلبك")).toBeVisible();
  await guest.close();

  await page.goto("/form-requests");
  await page.getByLabel("بحث بالاسم").fill(`نموذج${stamp}`);
  await page.getByRole("button", { name: "بحث" }).click();
  await expect(page.getByRole("heading", { name: `نموذج${stamp}` })).toBeVisible();
  await page.getByRole("button", { name: "عرض" }).click();
  await page.getByRole("button", { name: "اعتماد الكل" }).click();
  await expect(page.getByRole("button", { name: "اعتماد الكل" })).toHaveCount(0);

  const details = await page.request.get(`/api/v1/people/${id}`);
  expect(details.ok()).toBeTruthy();
  const body = (await details.json()) as { phone: string; kunya: string; children: { fullName: string }[] };
  expect(body.phone).toBe("0591111111");
  expect(body.kunya).toBe(`أبو ${childName}`);
  expect(body.children.some((c) => c.fullName.includes(childName))).toBeTruthy();
});
