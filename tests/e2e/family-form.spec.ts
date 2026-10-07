import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASS, ADMIN_USER, login } from "./helpers";

/** fetch من الصفحة يرسل Origin مثل المتصفح. page.request لا يرسله فترفضه حماية CSRF. */
async function api(
  page: Page,
  path: string,
  method: "GET" | "POST",
  body?: Record<string, unknown> | null,
): Promise<{ ok: boolean; status: number; json: unknown }> {
  return page.evaluate(
    async ({ path, method, body }) => {
      const res = await fetch(path, {
        method,
        credentials: "same-origin",
        headers: body == null ? undefined : { "content-type": "application/json" },
        body: body == null ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      let json: unknown = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      return { ok: res.ok, status: res.status, json };
    },
    { path, method, body: body ?? null },
  );
}

test("نموذج العائلة: تحقق وتعديل واعتماد", async ({ page, browser }) => {
  const stamp = Date.now().toString().slice(-8);
  const nationalId = `8${stamp}`;
  const childName = `وليد${stamp}`;
  let personId = "";
  let childId = "";
  let openedForm = false;
  try {
    await login(page, ADMIN_USER, ADMIN_PASS);

    const created = await api(page, "/api/v1/people", "POST", {
      firstName: `نموذج${stamp}`,
      gender: "MALE",
      lifeStatus: "ALIVE",
      nationalId,
      birthDate: "1990-06-15",
      motherName: "فاطمة",
      phone: "0590000000",
    });
    expect(created.ok, `POST /api/v1/people → ${created.status}`).toBeTruthy();
    personId = (created.json as { id: string }).id;

    await page.goto("/settings?tab=form");
    await expect(page.getByText(/النموذج (مفتوح|مغلق)/)).toBeVisible();
    const openButton = page.getByRole("button", { name: "فتح النموذج" });
    if (await openButton.isVisible()) {
      await openButton.click();
      openedForm = true;
    }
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

    const details = await api(page, `/api/v1/people/${personId}`, "GET");
    expect(details.ok, `GET person → ${details.status}`).toBeTruthy();
    const body = details.json as { phone: string; kunya: string; children: { id: string; fullName: string }[] };
    expect(body.phone).toBe("0591111111");
    expect(body.kunya).toBe(`أبو ${childName}`);
    const child = body.children.find((item) => item.fullName.includes(childName));
    expect(child).toBeTruthy();
    childId = child?.id ?? "";
  } finally {
    if (personId && !childId) {
      const again = await api(page, `/api/v1/people/${personId}`, "GET");
      if (again.ok) {
        const body = again.json as { children?: { id: string; fullName: string }[] };
        childId = body.children?.find((item) => item.fullName.includes(childName))?.id ?? "";
      }
    }
    if (childId) await api(page, `/api/v1/people/${childId}/delete`, "POST", {});
    if (personId) await api(page, `/api/v1/people/${personId}/delete`, "POST", {});
    if (openedForm) {
      await page.goto("/settings?tab=form");
      const closeButton = page.getByRole("button", { name: "إغلاق النموذج" });
      if (await closeButton.isVisible()) await closeButton.click();
    }
  }
});
