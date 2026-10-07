import { describe, it, expect } from "vitest";
import { guardApiRequest, checkContentType } from "@/lib/request-guard";
import { assertCanModifyUser } from "@/lib/users";

const URL_ = "https://family.example.com/api/v1/people";
const h = (o: Record<string, string>) => new Headers({ host: "family.example.com", "x-forwarded-proto": "https", ...o });

describe("guardApiRequest", () => {
  it("يسمح بالطلبات الآمنة بلا Origin", () => {
    expect(guardApiRequest("GET", URL_, h({})).ok).toBe(true);
  });
  it("يقبل POST من نفس الأصل", () => {
    const r = guardApiRequest("POST", URL_, h({ origin: "https://family.example.com", "content-type": "application/json" }));
    expect(r.ok).toBe(true);
  });
  it("يرفض أصلًا آخر حتى لو كان نطاقًا شقيقًا", () => {
    const r = guardApiRequest("POST", URL_, h({ origin: "https://evil.sslip.io", "content-type": "application/json" }));
    expect(r).toMatchObject({ ok: false, status: 403 });
  });
  it("يرفض اختلاف البروتوكول", () => {
    const r = guardApiRequest("POST", URL_, h({ origin: "http://family.example.com" }));
    expect(r).toMatchObject({ ok: false, status: 403 });
  });
  it("بلا Origin: يعتمد على Sec-Fetch-Site", () => {
    expect(guardApiRequest("DELETE", URL_, h({ "sec-fetch-site": "same-origin" })).ok).toBe(true);
    expect(guardApiRequest("DELETE", URL_, h({ "sec-fetch-site": "same-site" })).ok).toBe(false);
    expect(guardApiRequest("DELETE", URL_, h({})).ok).toBe(false);
  });
  it("يرفض text/plain بـ 415 حتى من نفس الأصل", () => {
    const r = guardApiRequest("POST", URL_, h({ origin: "https://family.example.com", "content-type": "text/plain" }));
    expect(r).toMatchObject({ ok: false, status: 415 });
  });
});

describe("Origin: null (نموذج تنقّلي)", () => {
  const form = "application/x-www-form-urlencoded";
  it("يُقبل لنموذج same-origin فقط", () => {
    expect(guardApiRequest("POST", "https://family.example.com/api/auth/login-form", h({ origin: "null", "content-type": form, "sec-fetch-site": "same-origin" })).ok).toBe(true);
  });
  it("يُرفض بدون Sec-Fetch-Site أو من موقع آخر أو لغير النماذج", () => {
    expect(guardApiRequest("POST", URL_, h({ origin: "null", "content-type": form })).ok).toBe(false);
    expect(guardApiRequest("POST", URL_, h({ origin: "null", "content-type": form, "sec-fetch-site": "cross-site" })).ok).toBe(false);
    expect(guardApiRequest("POST", URL_, h({ origin: "null", "content-type": "application/json", "sec-fetch-site": "same-origin" })).ok).toBe(false);
  });
});

describe("checkContentType", () => {
  it("يسمح بـ multipart لمسارات الرفع فقط", () => {
    const mp = h({ "content-type": "multipart/form-data; boundary=x" });
    expect(checkContentType("/api/v1/people/abc/photo", mp)).toBe(true);
    expect(checkContentType("/api/v1/people", mp)).toBe(false);
  });
  it("جسم بلا content-type مسموح (طلب فارغ)", () => {
    expect(checkContentType("/api/v1/people/abc/detach", h({}))).toBe(true);
  });
});

describe("assertCanModifyUser", () => {
  const admin = { id: "1", username: "admin" };
  const other = { id: "2", username: "manager" };
  it("حساب admin يعدّل الجميع", () => {
    expect(() => assertCanModifyUser(admin, { id: "2", username: "manager", role: "ADMIN" })).not.toThrow();
  });
  it("مدير آخر لا يعدّل admin ولا مديرًا آخر", () => {
    expect(() => assertCanModifyUser(other, { ...admin, role: "ADMIN" })).toThrow(/محمي/);
    expect(() => assertCanModifyUser(other, { id: "3", username: "m2", role: "ADMIN" })).toThrow();
  });
  it("مدير آخر يعدّل المشاهدين", () => {
    expect(() => assertCanModifyUser(other, { id: "4", username: "v", role: "VIEWER" })).not.toThrow();
  });
});
