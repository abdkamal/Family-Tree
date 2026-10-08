import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { middleware } from "@/middleware";

describe("أصل طلبات النموذج", () => {
  it("يرفض Origin المختلف ويقبل نفس الأصل", () => {
    const rejected = middleware(new NextRequest("http://127.0.0.1/api/public/form/submit", {
      method: "POST",
      headers: {
        origin: "https://evil.example",
        host: "127.0.0.1",
        "content-type": "application/json",
      },
      body: "{}",
    }));
    expect(rejected.status).toBe(403);

    const accepted = middleware(new NextRequest("http://127.0.0.1/api/public/form/submit", {
      method: "POST",
      headers: {
        origin: "http://127.0.0.1",
        host: "127.0.0.1",
        "content-type": "application/json",
      },
      body: "{}",
    }));
    expect(accepted.status).toBe(200);

    const register = middleware(new NextRequest("http://127.0.0.1/api/public/form/register", {
      method: "POST",
      headers: { origin: "https://evil.example", host: "127.0.0.1", "content-type": "application/json" },
      body: "{}",
    }));
    expect(register.status).toBe(403);
  });
});
