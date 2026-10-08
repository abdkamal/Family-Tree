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

test("تسجيل فرد جديد: إرسال واعتماد تحت الأب", async ({ page, browser }) => {
  const stamp = Date.now().toString().slice(-8);
  const fatherName = `أب${stamp}`;
  const motherName = `أم${stamp}`;
  const childName = `فرد${stamp}`;
  const fatherNationalId = `9${stamp}`;
  const motherNationalId = `6${stamp}`;
  const childNationalId = `7${stamp}`;
  let fatherId = "";
  let motherId = "";
  let childId = "";
  let openedForm = false;
  let guest: Awaited<ReturnType<typeof browser.newContext>> | null = null;
  try {
    await login(page, ADMIN_USER, ADMIN_PASS);

    const father = await api(page, "/api/v1/people", "POST", {
      firstName: fatherName,
      fatherName: "علي",
      familyName: "النجار",
      gender: "MALE",
      lifeStatus: "ALIVE",
      nationalId: fatherNationalId,
    });
    expect(father.ok, `POST father → ${father.status}`).toBeTruthy();
    fatherId = (father.json as { id: string }).id;

    const mother = await api(page, "/api/v1/people", "POST", {
      firstName: motherName,
      gender: "FEMALE",
      lifeStatus: "ALIVE",
      nationalId: motherNationalId,
    });
    expect(mother.ok, `POST mother → ${mother.status}`).toBeTruthy();
    motherId = (mother.json as { id: string }).id;

    const spouse = await api(page, "/api/v1/relationships", "POST", {
      action: "add-spouse",
      personId: fatherId,
      mode: "existing",
      relatedId: motherId,
    });
    expect(spouse.ok, `POST spouse → ${spouse.status}`).toBeTruthy();

    await page.goto("/settings?tab=form");
    await expect(page.getByText(/النموذج (مفتوح|مغلق)/)).toBeVisible();
    const openButton = page.getByRole("button", { name: "فتح النموذج" });
    if (await openButton.isVisible()) {
      await openButton.click();
      openedForm = true;
    }
    await expect(page.getByText("النموذج مفتوح")).toBeVisible();

    guest = await browser.newContext();
    const form = await guest.newPage();
    await form.goto("/update");
    await form.getByRole("button", { name: "لست مسجّلًا في الشجرة؟ سجّل بياناتك" }).click();
    await expect(form.getByRole("heading", { name: "تسجيل فرد جديد" })).toBeVisible();
    await form.getByLabel("الاسم الأول").fill(childName);
    await form.getByLabel("اسم الأب").fill(fatherName);
    await form.getByLabel("اسم الجد").fill("علي");
    await form.getByLabel("الجنس").selectOption("MALE");
    await form.getByLabel("يوم تاريخ الميلاد").selectOption("4");
    await form.getByLabel("شهر تاريخ الميلاد").selectOption("4");
    await form.getByLabel("سنة تاريخ الميلاد").selectOption("2010");
    await form.getByLabel("رقم الهوية").fill(childNationalId);
    await form.getByLabel("اسم الأم").fill(motherName);
    await form.getByLabel("رقم هوية الأب").fill(fatherNationalId);
    await form.getByLabel("رقم الهاتف").fill(`059${stamp.slice(0, 7)}`);
    await form.getByRole("button", { name: "إرسال الطلب" }).click();
    await expect(form.getByText("وصل طلبك")).toBeVisible();
    await expect(form.getByText(/^FT-/)).toBeVisible();
    await guest.close();
    guest = null;

    await page.goto("/form-requests");
    await page.getByLabel("بحث بالاسم").fill(childName);
    await page.getByRole("button", { name: "بحث" }).click();
    await expect(page.getByRole("heading", { name: `تسجيل فرد جديد: ${childName}` })).toBeVisible();
    await page.getByRole("button", { name: "عرض" }).click();
    await expect(page.getByLabel("اختيار الأم")).toHaveValue(motherId);
    await page.getByRole("button", { name: "اعتماد", exact: true }).click();
    await expect(page.getByRole("button", { name: "اعتماد", exact: true })).toHaveCount(0);

    const fatherDetails = await api(page, `/api/v1/people/${fatherId}`, "GET");
    expect(fatherDetails.ok, `GET father → ${fatherDetails.status}`).toBeTruthy();
    const children = (fatherDetails.json as { children: { id: string; fullName: string }[] }).children;
    const created = children.find((item) => item.fullName.includes(childName));
    expect(created).toBeTruthy();
    childId = created?.id ?? "";

    const childDetails = await api(page, `/api/v1/people/${childId}`, "GET");
    expect(childDetails.ok, `GET child → ${childDetails.status}`).toBeTruthy();
    const body = childDetails.json as { father: { id: string } | null; mother: { id: string } | null };
    expect(body.father?.id).toBe(fatherId);
    expect(body.mother?.id).toBe(motherId);
  } finally {
    if (guest) await guest.close();
    if (fatherId && !childId) {
      const again = await api(page, `/api/v1/people/${fatherId}`, "GET");
      if (again.ok) {
        const children = (again.json as { children?: { id: string; fullName: string }[] }).children;
        childId = children?.find((item) => item.fullName.includes(childName))?.id ?? "";
      }
    }
    if (childId) await api(page, `/api/v1/people/${childId}/delete`, "POST", {});
    if (motherId) await api(page, `/api/v1/people/${motherId}/delete`, "POST", {});
    if (fatherId) await api(page, `/api/v1/people/${fatherId}/delete`, "POST", {});
    if (openedForm) {
      await page.goto("/settings?tab=form");
      const closeButton = page.getByRole("button", { name: "إغلاق النموذج" });
      if (await closeButton.isVisible()) await closeButton.click();
    }
  }
});
