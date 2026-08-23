import { describe, it, expect } from "vitest";
import { cardTextColor, pickCardCategory, DEFAULT_CARD_COLORS } from "@/lib/card-colors";

const alive = (gender: "MALE" | "FEMALE", age: number | null) =>
  ({ gender, lifeStatus: "ALIVE" as const, age });
const dead = (gender: "MALE" | "FEMALE", age: number | null) =>
  ({ gender, lifeStatus: "DECEASED" as const, age });

describe("أولوية ألوان البطاقات: متوفى > أقل من 18 > أنثى > افتراضي", () => {
  it("ذكر حيّ بالغ → افتراضي", () => {
    expect(pickCardCategory(alive("MALE", 30))).toBe("default");
  });
  it("أنثى حيّة بالغة → أنثى", () => {
    expect(pickCardCategory(alive("FEMALE", 30))).toBe("female");
  });
  it("ذكر حي داخل فلسطين → داخل فلسطين", () => {
    expect(pickCardCategory({ ...alive("MALE", 30), country: "فلسطين" })).toBe("insidePalestine");
  });
  it("الأنثى تسبق تصنيف داخل فلسطين", () => {
    expect(pickCardCategory({ ...alive("FEMALE", 30), country: "فلسطين" })).toBe("female");
  });
  it("ذكر حيّ تحت 18 → طفل", () => {
    expect(pickCardCategory(alive("MALE", 10))).toBe("child");
  });
  it("أنثى حيّة عمرها 12 → طفل (الطفولة تسبق الأنثى)", () => {
    expect(pickCardCategory(alive("FEMALE", 12))).toBe("child");
  });
  it("متوفى (ذكر) → متوفى", () => {
    expect(pickCardCategory(dead("MALE", 75))).toBe("deceased");
  });
  it("طفلة متوفاة → متوفى (الوفاة تسبق الطفولة)", () => {
    expect(pickCardCategory(dead("FEMALE", 8))).toBe("deceased");
  });
  it("أنثى متوفاة بالغة → متوفى", () => {
    expect(pickCardCategory(dead("FEMALE", 40))).toBe("deceased");
  });
  it("مجهول العمر حيّ ذكر → افتراضي (لا يُعتبر طفلًا)", () => {
    expect(pickCardCategory(alive("MALE", null))).toBe("default");
  });
  it("تعطيل قاعدة الأنثى يتخطّاها إلى الافتراضي", () => {
    expect(
      pickCardCategory(alive("FEMALE", 30), {
        ...DEFAULT_CARD_COLORS,
        femaleEnabled: false,
      }),
    ).toBe("default");
  });

  it("يختار نصًا فاتحًا للبطاقة الداكنة ونصًا داكنًا للبطاقة الفاتحة", () => {
    expect(cardTextColor("#a00000")).toBe("#f8fafc");
    expect(cardTextColor("#f6dede")).toBe("#17211d");
  });
});
