import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRateLimiter, clientIp, createLoginLimiter } from "@/lib/rate-limit";

beforeEach(() => {
  delete process.env.E2E_RELAX_LOGIN_LIMIT;
});
afterEach(() => {
  delete process.env.E2E_RELAX_LOGIN_LIMIT;
});

describe("createLoginLimiter", () => {
  it("IP مجهول: مستخدم واحد مُستنزَف لا يحجب مستخدمًا آخر", () => {
    const limited = createLoginLimiter(() => false);
    const h = new Headers();
    for (let i = 0; i < 11; i++) limited(h, "victim");
    expect(limited(h, "victim")).toBe(true);
    for (let i = 0; i < 25; i++) expect(limited(h, `other${i}`)).toBe(false);
  });
  it("مفتاح الاختبار يرفع الحد، وغيابه يُبقي حد الإنتاج", () => {
    delete process.env.E2E_RELAX_LOGIN_LIMIT;
    const production = createLoginLimiter(() => false);
    const headers = new Headers();
    for (let i = 0; i < 10; i++) expect(production(headers, "admin")).toBe(false);
    expect(production(headers, "admin")).toBe(true);

    process.env.E2E_RELAX_LOGIN_LIMIT = "1";
    const relaxed = createLoginLimiter(() => false);
    for (let i = 0; i < 40; i++) expect(relaxed(headers, "admin")).toBe(false);
  });
  it("IP معروف: حد IP يعمل عبر أسماء مختلفة", () => {
    const limited = createLoginLimiter(() => true);
    const h = new Headers({ "x-forwarded-for": "9.9.9.9" });
    let blocked = false;
    for (let i = 0; i < 40; i++) blocked = limited(h, `u${i}`) || blocked;
    expect(blocked).toBe(true);
  });
});

describe("createRateLimiter", () => {
  it("يحجب بعد تجاوز الحد داخل النافذة ثم يعيد الفتح", () => {
    const rl = createRateLimiter({ windowMs: 1000, max: 2 });
    expect(rl.hit("a", 0)).toBe(false);
    expect(rl.hit("a", 10)).toBe(false);
    expect(rl.hit("a", 20)).toBe(true);
    expect(rl.hit("b", 20)).toBe(false);
    expect(rl.hit("a", 2000)).toBe(false);
  });
  it("ينظّف المفاتيح المنتهية ويحدّ عدد المفاتيح", () => {
    const rl = createRateLimiter({ windowMs: 100, max: 5, maxKeys: 3 });
    rl.hit("a", 0);
    rl.hit("b", 0);
    rl.hit("c", 0);
    rl.hit("d", 1000);
    expect(rl.size()).toBeLessThanOrEqual(3);
    for (let i = 0; i < 50; i++) rl.hit(`k${i}`, 2000 + i);
    expect(rl.size()).toBeLessThanOrEqual(3);
  });
});

describe("clientIp", () => {
  const h = new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" });
  it("يتجاهل X-Forwarded-For بدون TRUST_PROXY", () => {
    expect(clientIp(h, false)).toBe("local");
  });
  it("يستخدم أول عنوان عند TRUST_PROXY", () => {
    expect(clientIp(h, true)).toBe("1.2.3.4");
  });
});
