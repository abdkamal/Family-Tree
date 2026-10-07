import { expect, test, type Page } from "@playwright/test";
import { ADMIN_PASS, ADMIN_USER, expectNode, login } from "./helpers";

async function api(
  page: Page,
  path: string,
  method: "POST",
  body?: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; json: { parentId?: string; childId?: string; childName?: string } }> {
  return page.evaluate(
    async ({ path, method, body }) => {
      const res = await fetch(path, {
        method,
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const text = await res.text();
      let json: { parentId?: string; childId?: string; childName?: string } = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = {};
      }
      return { ok: res.ok, status: res.status, json };
    },
    { path, method, body: body ?? {} },
  );
}

test("صحة البيانات: معاينة فرع مخفي وإظهاره في الشجرة", async ({ page }) => {
  test.setTimeout(180_000);
  const stamp = Date.now().toString().slice(-8);
  let parentId = "";
  let childId = "";
  try {
    await login(page, ADMIN_USER, ADMIN_PASS);
    const seeded = await api(page, "/api/v1/data-health/fixture", "POST", { stamp });
    expect(seeded.ok, `fixture ${seeded.status}`).toBeTruthy();
    parentId = seeded.json.parentId ?? "";
    childId = seeded.json.childId ?? "";
    const childName = seeded.json.childName ?? "";

    await page.goto("/data-health");
    await expect(page.getByRole("heading", { name: "صحة البيانات" })).toBeVisible();
    const card = page.locator("section").filter({ hasText: childName });
    await expect(card.getByRole("link", { name: childName, exact: true })).toBeVisible();
    await card.getByRole("button", { name: "إظهار كفرع مستقل" }).click();
    const dialog = page.getByRole("dialog", { name: "معاينة الإصلاح" });
    await expect(dialog.getByText(childName)).toBeVisible();
    await dialog.getByRole("button", { name: "تأكيد الإصلاح" }).click();
    await expect(page.getByText(/database-before-repair-.+\.ftbackup/)).toBeVisible();

    await page.goto(`/?person=${childId}`);
    await expectNode(page, childName);
  } finally {
    if (childId) await api(page, `/api/v1/people/${childId}/delete`, "POST", {});
    if (parentId) await api(page, `/api/v1/people/${parentId}/delete`, "POST", {});
  }
});
