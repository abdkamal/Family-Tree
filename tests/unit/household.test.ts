import { describe, expect, it } from "vitest";
import { householdSize } from "@/lib/household";
import { maritalStatusLabel } from "@/lib/marital";

const alive = (id: string) => ({ id, lifeStatus: "ALIVE" as const });
const dead = (id: string) => ({ id, lifeStatus: "DECEASED" as const });

describe("حجم الأسرة", () => {
  it("يستبعد المتوفى ويحسب الشخص والأزواج والأبناء بلا تكرار", () => {
    const shared = alive("child");
    const size = householdSize({
      self: alive("self"),
      spouses: [alive("wife"), dead("late"), shared, alive("wife")],
      children: [shared, alive("son"), dead("gone")],
    });
    expect(size).toEqual({ total: 4, self: 1, spouses: 2, children: 1 });
  });

  it("لا يحسب الشخص المتوفى ويُبقي الأحياء من أسرته", () => {
    const size = householdSize({
      self: dead("self"),
      spouses: [alive("wife"), alive("wife2")],
      children: [alive("son")],
    });
    expect(size).toEqual({ total: 3, self: 0, spouses: 2, children: 1 });
  });
});

describe("تسميات الحالة الاجتماعية", () => {
  it("تفرّق بين الجنسين وتستخدم صيغة عامة بلا جنس", () => {
    expect(maritalStatusLabel("SINGLE", "MALE")).toBe("أعزب");
    expect(maritalStatusLabel("SINGLE", "FEMALE")).toBe("عزباء");
    expect(maritalStatusLabel("MARRIED", "FEMALE")).toBe("متزوجة");
    expect(maritalStatusLabel("DIVORCED", "MALE")).toBe("مطلق");
    expect(maritalStatusLabel("WIDOWED", "FEMALE")).toBe("أرملة");
    expect(maritalStatusLabel("MARRIED", null)).toBe("متزوج/متزوجة");
    expect(maritalStatusLabel(null, "MALE")).toBe("غير محدد");
  });
});
