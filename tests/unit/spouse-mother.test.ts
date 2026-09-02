import { describe, expect, it } from "vitest";
import { spouseMotherMessage } from "@/lib/spouse-mother-message";
import type { SpouseMotherAssignment } from "@/lib/relations";

const base: SpouseMotherAssignment = {
  motherId: "mother", fatherId: "father", motherName: "أم", fatherName: "أب", linkedChildren: [],
  preservedMothers: 0, skippedDates: 0, reason: "completed",
};
describe("mother relationship result messages", () => {
  it("reports linked children and protected mothers", () => {
    const text = spouseMotherMessage({ ...base, linkedChildren: [{ id: "child", name: "محمد" }], preservedMothers: 2 });
    expect(text).toContain("كأم لـ 1");
    expect(text).toContain("لدى 2");
    expect(text).toContain("دون تغيير");
  });
  it("does not claim automatic motherhood when multiple wives exist", () => {
    const text = spouseMotherMessage({ ...base, reason: "multiple-spouses" });
    expect(text).toContain("يدويًا");
    expect(text).toContain("لم تتغير");
  });
  it("reports skipped date conflicts, not a blanket success", () => {
    expect(spouseMotherMessage({ ...base, skippedDates: 2 })).toContain("لم يُربط 2");
  });
  it("explains when there are no eligible children", () => {
    expect(spouseMotherMessage(base)).toContain("لا يوجد أبناء مؤهلون");
  });
  it("does not infer a mother when not applicable", () => {
    expect(spouseMotherMessage({ ...base, reason: "not-applicable" })).toContain("دون إضافة روابط أم");
  });
});
