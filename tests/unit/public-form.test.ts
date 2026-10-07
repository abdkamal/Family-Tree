import { describe, expect, it } from "vitest";
import {
  diffFields,
  firstArabicWord,
  maskSensitive,
  motherNameMatches,
  nationalIdsEqual,
} from "@/lib/public-form-match";

describe("مطابقة نموذج العائلة", () => {
  it("يطابق اسم الأم بعد تطبيع الهمزة والتاء المربوطة، بالكلمة الأولى أو بالأم المرتبطة", () => {
    expect(firstArabicWord("فاطمة علي")).toBe(firstArabicWord("فاطمه"));
    expect(motherNameMatches("فاطمة", "فاطمة علي", null)).toBe(true);
    expect(motherNameMatches("آمنة", "امنه", null)).toBe(true);
    expect(motherNameMatches("خديجة", null, "خديجة")).toBe(true);
    expect(motherNameMatches("سارة", "فاطمة", "خديجة")).toBe(false);
    expect(motherNameMatches("  ", "فاطمة", null)).toBe(false);
  });

  it("يوحّد أرقام الهوية العربية الهندية", () => {
    expect(nationalIdsEqual("١٢٣٤٥", "12345")).toBe(true);
    expect(nationalIdsEqual("۱۲۳", "123")).toBe(true);
    expect(nationalIdsEqual("123", "124")).toBe(false);
    expect(nationalIdsEqual("", "123")).toBe(false);
  });

  it("يخفي الهوية والهاتف ويبقي آخر أربعة", () => {
    expect(maskSensitive("123456789")).toBe("•••• 6789");
    expect(maskSensitive("059 123 4821")).toBe("•••• 4821");
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive("")).toBeNull();
  });

  it("يحفظ فرق الحقول المتغيرة فقط مع القيمة السابقة", () => {
    const diff = diffFields(
      { phone: "0590000000", city: "غزة", nationalId: "1" },
      { phone: "0591111111", city: "غزة", notes: "سر" },
      ["phone", "city", "nationalId"],
    );
    expect(diff.changes).toEqual({ phone: "0591111111" });
    expect(diff.before).toEqual({ phone: "0590000000" });
  });
});
