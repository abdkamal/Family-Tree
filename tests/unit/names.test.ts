import { describe, it, expect } from "vitest";
import {
  buildPersonDisplayName,
  deriveChildNameDefaults,
  normalizeNamePart,
  hasStructuredName,
} from "@/lib/names";

describe("buildPersonDisplayName", () => {
  it("يدمج الأجزاء الأربعة", () => {
    expect(
      buildPersonDisplayName({
        firstName: "محمد",
        fatherName: "أحمد",
        grandfatherName: "مصطفى",
        familyName: "أبو عقول",
      }),
    ).toBe("محمد أحمد مصطفى أبو عقول");
  });

  it("يتجاهل الأجزاء الفارغة/الغائبة", () => {
    expect(
      buildPersonDisplayName({
        firstName: "مصطفى",
        fatherName: null,
        grandfatherName: null,
        familyName: "أبو عقول",
      }),
    ).toBe("مصطفى أبو عقول");
  });

  it("يدعم الأسماء المركّبة داخل الجزء الواحد", () => {
    expect(
      buildPersonDisplayName({
        firstName: "عبد الرحمن",
        fatherName: "عبد الله",
        grandfatherName: null,
        familyName: "أبو عقول",
      }),
    ).toBe("عبد الرحمن عبد الله أبو عقول");
  });

  it("لا مسافات مزدوجة", () => {
    expect(
      buildPersonDisplayName({
        firstName: "  محمد  ",
        familyName: "  أبو   عقول ",
      }),
    ).toBe("محمد أبو عقول");
  });

  it("يعود إلى الاسم القديم إن لم توجد أجزاء", () => {
    expect(
      buildPersonDisplayName({ legacyFullName: "عبد الرحمن محمد أبو عقول" }),
    ).toBe("عبد الرحمن محمد أبو عقول");
  });

  it("سلسلة فارغة إن لا شيء", () => {
    expect(buildPersonDisplayName({})).toBe("");
  });
});

describe("deriveChildNameDefaults", () => {
  it("يشتقّ من الأب", () => {
    expect(
      deriveChildNameDefaults({
        firstName: "أحمد",
        fatherName: "مصطفى",
        grandfatherName: "محمود",
        familyName: "أبو عقول",
      }),
    ).toEqual({
      fatherName: "أحمد",
      grandfatherName: "مصطفى",
      familyName: "أبو عقول",
    });
  });

  it("لا يخترع بيانات ناقصة", () => {
    expect(
      deriveChildNameDefaults({
        firstName: "أحمد",
        fatherName: null,
        familyName: "أبو عقول",
      }),
    ).toEqual({
      fatherName: "أحمد",
      grandfatherName: null,
      familyName: "أبو عقول",
    });
  });

  it("تسلسل الأجيال", () => {
    // جيل 1: مصطفى محمود أبو عقول
    const g1 = {
      firstName: "مصطفى",
      fatherName: "محمود",
      grandfatherName: null,
      familyName: "أبو عقول",
    };
    const g2d = deriveChildNameDefaults(g1);
    expect(g2d).toEqual({
      fatherName: "مصطفى",
      grandfatherName: "محمود",
      familyName: "أبو عقول",
    });
    // جيل 2: أحمد مصطفى محمود أبو عقول
    const g2 = { firstName: "أحمد", ...g2d };
    const g3d = deriveChildNameDefaults(g2);
    expect(g3d).toEqual({
      fatherName: "أحمد",
      grandfatherName: "مصطفى",
      familyName: "أبو عقول",
    });
  });
});

describe("normalizeNamePart / hasStructuredName", () => {
  it("يقصّ ويدمج المسافات", () => {
    expect(normalizeNamePart("  عبد   الله ")).toBe("عبد الله");
    expect(normalizeNamePart("   ")).toBeNull();
    expect(normalizeNamePart(null)).toBeNull();
  });
  it("يكتشف وجود أجزاء منظّمة", () => {
    expect(hasStructuredName({ firstName: "محمد" })).toBe(true);
    expect(hasStructuredName({ legacyFullName: "قديم" })).toBe(false);
  });
});
