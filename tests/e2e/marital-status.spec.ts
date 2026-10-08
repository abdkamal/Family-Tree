import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASS, ADMIN_USER, login } from "./helpers";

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
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      return { ok: res.ok, status: res.status, json };
    },
    { path, method, body: body ?? null },
  );
}

test("الحالة الاجتماعية وعدد أفراد الأسرة في لوحة الشخص", async ({ page }) => {
  const stamp = Date.now().toString().slice(-8);
  const name = `حالة${stamp}`;
  let personId = "";
  try {
    await login(page, ADMIN_USER, ADMIN_PASS);
    const created = await api(page, "/api/v1/people", "POST", {
      firstName: name,
      gender: "MALE",
      lifeStatus: "ALIVE",
    });
    expect(created.ok, `POST person → ${created.status}`).toBeTruthy();
    personId = (created.json as { id: string }).id;

    await page.goto(`/?drawer=${personId}`);
    await expect(page.getByText("عدد أفراد الأسرة")).toBeVisible();
    await expect(page.getByText("غير محدد")).toBeVisible();
    await page.getByRole("button", { name: "تعديل" }).click();
    await page.getByLabel("الحالة الاجتماعية").selectOption({ label: "أعزب" });
    await page.getByRole("button", { name: "حفظ التعديلات" }).click();
    await expect(page.getByText("أعزب")).toBeVisible();
    await expect(page.getByText("عدد أفراد الأسرة")).toBeVisible();
  } finally {
    if (personId) await api(page, `/api/v1/people/${personId}/delete`, "POST", {});
  }
});
