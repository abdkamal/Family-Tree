import { describe, it, expect } from "vitest";
import { sessionCookieName } from "@/lib/cookie-names";
import { isHttpsHeaders } from "@/lib/request-guard";

describe("sessionCookieName", () => {
  it("HTTPS يعتمد __Host- فقط", () => {
    expect(sessionCookieName(true)).toBe("__Host-ft_session");
  });
  it("HTTP يعتمد الاسم العادي", () => {
    expect(sessionCookieName(false)).toBe("ft_session");
  });
});

describe("isHttpsHeaders", () => {
  it("يقرأ x-forwarded-proto أولًا", () => {
    expect(isHttpsHeaders(new Headers({ "x-forwarded-proto": "https" }), "http://x/")).toBe(true);
    expect(isHttpsHeaders(new Headers({ "x-forwarded-proto": "http" }), "https://x/")).toBe(false);
  });
  it("يرجع إلى بروتوكول الرابط ثم http", () => {
    expect(isHttpsHeaders(new Headers(), "https://x/")).toBe(true);
    expect(isHttpsHeaders(new Headers())).toBe(false);
  });
});
