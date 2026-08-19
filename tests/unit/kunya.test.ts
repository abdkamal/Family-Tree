import { describe, it, expect } from "vitest";
import { computeAutoKunya, pickEldestSon } from "@/lib/kunya";

describe("الكنية التلقائية من الابن الأكبر", () => {
  it("أبو خالد: الأكبر ميلادًا خالد (1990) قبل محمود (1994)", () => {
    const sons = [
      { firstName: "محمود", birthDate: "1994-01-01", order: 1 },
      { firstName: "خالد", birthDate: "1990-01-01", order: 2 },
    ];
    expect(computeAutoKunya("MALE", sons)).toBe("أبو خالد");
    expect(computeAutoKunya("FEMALE", sons)).toBe("أم خالد");
  });

  it("عند غياب الميلاد يُستخدم الترتيب المسجّل (الأقدم أولًا)", () => {
    const sons = [
      { firstName: "عمر", birthDate: null, order: 5 },
      { firstName: "زيد", birthDate: null, order: 2 },
    ];
    expect(computeAutoKunya("MALE", sons)).toBe("أبو زيد");
  });

  it("من له ميلاد يسبق من لا ميلاد له", () => {
    const sons = [
      { firstName: "بلا", birthDate: null, order: 1 },
      { firstName: "معلوم", birthDate: "2000-06-01", order: 9 },
    ];
    expect(pickEldestSon(sons)?.firstName).toBe("معلوم");
  });

  it("لا كنية إن لم يوجد ابن ذكر", () => {
    expect(computeAutoKunya("MALE", [])).toBeNull();
  });
});
