import { chromium, type FullConfig, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "node:url";
import { ADMIN_PASS, ADMIN_USER, VIEWER_PASS, VIEWER_USER, login } from "./helpers";

const authDir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".auth");

async function saveSession(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  baseURL: string,
  username: string,
  password: string,
  file: string,
  afterLogin?: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext({ baseURL, locale: "ar" });
  const page = await context.newPage();
  await login(page, username, password);
  if (afterLogin) await afterLogin(page);
  await context.storageState({ path: file });
  await context.close();
}

/** دخول واحد لكل دور قبل الاختبارات، وتجهيز حساب المشاهد إن لم يكن موجودًا. */
export default async function globalSetup(_config: FullConfig) {
  fs.mkdirSync(authDir, { recursive: true });
  const baseURL = process.env.E2E_BASE_URL || "http://127.0.0.1:3100";
  const browser = await chromium.launch();
  try {
    await saveSession(browser, baseURL, ADMIN_USER, ADMIN_PASS, path.join(authDir, "admin.json"), async (page) => {
      const status = await page.evaluate(
        async ({ username, password }) => {
          const res = await fetch("/api/v1/users", {
            method: "POST",
            credentials: "same-origin",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ username, password, role: "VIEWER" }),
          });
          return res.status;
        },
        { username: VIEWER_USER, password: VIEWER_PASS },
      );
      if (status !== 201 && status !== 409) throw new Error(`viewer seed status ${status}`);
    });
    await saveSession(browser, baseURL, VIEWER_USER, VIEWER_PASS, path.join(authDir, "viewer.json"));
  } finally {
    await browser.close();
  }
}
