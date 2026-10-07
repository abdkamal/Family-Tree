import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));

import { getCurrentUser } from "@/lib/session";
import { GET, POST } from "@/app/api/v1/data-health/route";
import { POST as preview } from "@/app/api/v1/data-health/preview/route";
import { POST as repair } from "@/app/api/v1/data-health/repair/route";
import { POST as fixture } from "@/app/api/v1/data-health/fixture/route";

const session = vi.mocked(getCurrentUser);
const viewer = { id: "viewer", username: "viewer1", role: "VIEWER" as const, mustChangePassword: false };

beforeEach(() => {
  session.mockReset();
  delete process.env.E2E_HEALTH_FIXTURE;
});

describe("data health access", () => {
  it("المشاهد يتلقى 403 على الفحص والمعاينة والإصلاح", async () => {
    session.mockResolvedValue(viewer);
    const get = await GET(new NextRequest("http://127.0.0.1/api/v1/data-health"));
    const scanned = await POST();
    const previewRes = await preview(new NextRequest("http://127.0.0.1/api/v1/data-health/preview", {
      method: "POST",
      body: JSON.stringify({ code: "UNREACHABLE_BRANCH", all: true }),
    }));
    const repairRes = await repair(new NextRequest("http://127.0.0.1/api/v1/data-health/repair", {
      method: "POST",
      body: JSON.stringify({ code: "UNREACHABLE_BRANCH", all: true, fingerprint: "a".repeat(64) }),
    }));
    expect(get.status).toBe(403);
    expect(scanned.status).toBe(403);
    expect(previewRes.status).toBe(403);
    expect(repairRes.status).toBe(403);
  });

  it("بذرة الاختبار تبقى 404 بلا تفعيل صريح", async () => {
    session.mockResolvedValue({ id: "admin", username: "admin", role: "ADMIN", mustChangePassword: false });
    const res = await fixture(new NextRequest("http://127.0.0.1/api/v1/data-health/fixture", {
      method: "POST",
      body: JSON.stringify({ stamp: "1234abcd" }),
    }));
    expect(res.status).toBe(404);
  });
});
