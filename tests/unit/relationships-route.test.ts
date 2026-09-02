import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/lib/session", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn() }));
vi.mock("@/lib/relations", () => ({
  addParent: vi.fn(), addExistingChild: vi.fn(), addSpouse: vi.fn(), addSibling: vi.fn(),
  createChildOf: vi.fn(), createParentOf: vi.fn(), createSpouseOf: vi.fn(), createSiblingOf: vi.fn(),
}));
import { getCurrentUser } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { addSpouse, createSpouseOf } from "@/lib/relations";
import { POST } from "@/app/api/v1/relationships/route";

const dad = "00000000-0000-4000-8000-000000000001";
const mom = "00000000-0000-4000-8000-000000000002";
const assignment = { motherId: mom, fatherId: dad, motherName: "فاطمة", fatherName: "أحمد", linkedChildren: [{ id: "child", name: "محمد" }], preservedMothers: 1, skippedDates: 0, reason: "completed" as const };
const request = (body: unknown) => new NextRequest("http://localhost/api/v1/relationships", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "admin", username: "admin", role: "ADMIN", mustChangePassword: false });
});
describe("spouse API result and audit", () => {
  it("returns and records child links when selecting an existing wife", async () => {
    vi.mocked(addSpouse).mockResolvedValue({ id: "relation", personAId: dad, personBId: mom, createdAt: new Date(), motherAssignment: assignment });
    const response = await POST(request({ action: "add-spouse", mode: "existing", personId: dad, relatedId: mom }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ motherAssignment: assignment, message: expect.stringContaining("كأم لـ 1") });
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      entityLabel: "أحمد / فاطمة",
      metadata: { motherAssignment: assignment, changes: [{ field: "الأم — محمد", from: "أم غير مسجلة", to: "فاطمة" }] },
      summary: expect.stringContaining("كأم لـ 1"),
    }));
  });
  it("returns and records mother links when creating a new wife", async () => {
    vi.mocked(createSpouseOf).mockResolvedValue({ id: mom, motherAssignment: assignment });
    const response = await POST(request({ action: "add-spouse", mode: "new", personId: dad, person: { firstName: "فاطمة", gender: "FEMALE", lifeStatus: "ALIVE" } }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: mom, motherAssignment: assignment });
    expect(recordAudit).toHaveBeenCalledTimes(1);
  });
  it("rejects unauthenticated and viewer writes before relationship work", async () => {
    const body = { action: "add-spouse", mode: "existing", personId: dad, relatedId: mom };
    vi.mocked(getCurrentUser).mockResolvedValue(null);
    expect((await POST(request(body))).status).toBe(401);
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "viewer", username: "viewer", role: "VIEWER", mustChangePassword: false });
    expect((await POST(request(body))).status).toBe(403);
    expect(addSpouse).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
